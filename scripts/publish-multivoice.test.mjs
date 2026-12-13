import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { buildMultiVoiceHls } from './build-multi-voice-hls.mjs';
import { parseEpisodeArgs, publishEpisode } from './publish-multivoice.mjs';

const exec = promisify(execFile);
const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const run = (args, options = {}) => exec(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
  windowsHide: true, ...options,
});

test('publisher accepts Windows paths, signed offsets and paired opening times', () => {
  const args = ['--shikimori-id', '9', '--anime-id', '9', '--episode', '1', '--video', 'video.mkv',
    '--voice', String.raw`Студийная Банда:C:\Media\audio.mkv:-250`, '--sub', String.raw`Русские:C:\Media\sub.ass`];
  const { episode, voices, subtitles } = parseEpisodeArgs([...args, '--op-start', '0', '--op-end', '85']);
  assert.equal(episode.op_start, 0);
  assert.equal(episode.op_end, 85);
  assert.deepEqual(voices[0], { studio: 'Студийная Банда', path: String.raw`C:\Media\audio.mkv`, offsetMs: -250 });
  assert.deepEqual(subtitles[0], { label: 'Русские', path: String.raw`C:\Media\sub.ass`, lang:'ru' });
  const ukrainian = parseEpisodeArgs([...args,'--voice',String.raw`Amanogawa@ua:C:\Media\ua.mkv:80`,
    '--sub',String.raw`Українські@uk:C:\Media\uk.ass`]);
  assert.equal(ukrainian.voices[1].lang,'uk');
  assert.equal(ukrainian.subtitles[1].lang,'uk');
  assert.throws(() => parseEpisodeArgs([...args, '--op-start', '5']), /--op-end/);
});

async function signalStart(playlist) {
  const rate = 8000;
  const directory = dirname(playlist);
  const segments = (await readFile(playlist, 'utf8')).split(/\r?\n/).filter(line => line.endsWith('.m4s'));
  const source = join(directory, 'test-audio.mp4');
  const fragments = await Promise.all(['init.mp4', ...segments].map(file => readFile(join(directory, file))));
  await writeFile(source, Buffer.concat(fragments));
  const { stdout } = await run([
    '-i', source, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1',
  ], { encoding: 'buffer' });
  for (let index = 0; index < stdout.length / 2; index++) {
    if (Math.abs(stdout.readInt16LE(index * 2)) > 3000) return index / rate;
  }
  throw new Error('No audio signal in generated rendition');
}

test('FFmpeg builds a shared video with aligned, delayed and advanced audio and the publisher commits after upload', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'komi-hls-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const videoPath = join(directory, 'video.mp4');
  const audioPath = join(directory, 'audio.mkv');
  const subPath = join(directory, 'sample.ass');
  const outputDir = join(directory, 'hls');
  await run(['-f', 'lavfi', '-i', 'color=blue:s=160x90:r=24:d=8', '-an',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '96', videoPath]);
  await run(['-f', 'lavfi', '-i', 'aevalsrc=if(between(t\\,2\\,4)\\,0.55*sin(2*PI*440*t)\\,0):s=48000:d=8',
    '-c:a', 'pcm_s16le', audioPath]);
  await writeFile(subPath, '[Script Info]\nTitle: Komi test\n');

  const voices = [
    { studio: 'Оригинал', path: audioPath, offsetMs: 0 },
    { studio: 'Студийная Банда', path: audioPath, offsetMs: 600 },
    { studio: 'Третья студия', path: audioPath, offsetMs: -600 },
  ];
  const built = await buildMultiVoiceHls({ videoPath, voices, outputDir });
  const master = await readFile(built.masterPath, 'utf8');
  assert.equal(master.match(/#EXT-X-STREAM-INF:/g).length, 1);
  assert.equal(master.match(/#EXT-X-MEDIA:TYPE=AUDIO/g).length, 3);
  assert.equal(master.match(/DEFAULT=YES/g).length, 1);
  assert.match(master, /NAME="Студийная Банда"/);
  assert.match(master, /\nvideo\/index\.m3u8\n/);
  for (const [index, expected] of [2, 2.6, 1.4].entries()) {
    const actual = await signalStart(join(outputDir, `audio-${index}`, 'index.m3u8'));
    assert.ok(Math.abs(actual - expected) < 0.09, `Track ${index}: signal starts at ${actual}s instead of ${expected}s`);
  }

  const uploads = new Map();
  const requests = [];
  let listed = 0;
  let leases = 0;
  const server = createServer(async (request, response) => {
    const body = [];
    for await (const chunk of request) body.push(chunk);
    if (request.method === 'GET' && new URL(request.url,'http://localhost').searchParams.get('list-type') === '2') {
      listed++;
      response.setHeader('content-type','application/xml');
      response.end('<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>existing.m4s</Key><Size>42</Size></Contents></ListBucketResult>');
      return;
    }
    if (request.method === 'POST' && /\/rpc\/(acquire|release)_media_upload_slot$/.test(request.url)) {
      const {p_bucket,p_lease_id} = JSON.parse(Buffer.concat(body));
      assert.equal(p_bucket,'test');
      assert.match(p_lease_id,/^[a-f0-9-]{36}$/);
      const acquire = request.url.includes('acquire');
      leases += acquire ? 1 : -1;
      assert.equal(leases,acquire ? 1 : 0);
      response.setHeader('content-type','application/json');
      response.end(acquire ? 'true' : 'null');
      return;
    }
    if (request.method === 'PUT') {
      assert.equal(request.headers['x-amz-security-token'],'test-session');
      requests.push(request.url);
      uploads.set(request.url, { body: Buffer.concat(body), type: request.headers['content-type'] });
      response.end();
      return;
    }
    if (request.method === 'POST' && request.url === '/rest/v1/rpc/publish_self_hosted_episode') {
      requests.push(JSON.parse(Buffer.concat(body)));
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify('test-id'));
      return;
    }
    response.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const address = `http://127.0.0.1:${server.address().port}`;
  const env = {
    MEDIA_S3_BUCKET: 'test', MEDIA_S3_ENDPOINT: address, MEDIA_S3_ACCESS_KEY: 'test-access',
    MEDIA_S3_SECRET_KEY: 'test-secret', MEDIA_S3_SESSION_TOKEN: 'test-session', MEDIA_CDN_PUBLIC_URL: 'https://media.example/cdn/',
    MEDIA_MAX_STORAGE_GB:'0.001',
    SUPABASE_URL: address, SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
  };
  const job = { videoPath, voices, subtitles: [{ label: 'Русские', path: subPath }],
    episode: { anime_id: 9, shikimori_id: 9, episode_number: 1, source_type: 'self_hosted', op_start: 2, op_end: 6 } };
  const published = await publishEpisode(job, env, { checkMaster: async (url) => {
    assert.match(url, /^https:\/\/media\.example\/cdn\/self-hosted\/9\/1\/[^/]+\/master\.m3u8$/);
    assert.match(requests.at(-1), /\/master\.m3u8\?/);
    assert.ok([...uploads].some(([path, file]) => path.includes('/subtitles/1.ass') && file.type.startsWith('text/plain')));
    assert.ok([...uploads].some(([path, file]) => path.includes('.m4s') && file.type === 'video/iso.segment'));
  } });
  assert.equal(published.episodeId, 'test-id');
  assert.equal(requests.at(-1).p_episode.master_m3u8_url, published.master);
  assert.equal(requests.at(-1).p_voices.length, 3);
  assert.equal(requests.at(-1).p_subtitles[0].label, 'Русские');
  const files = uploads.size;
  const stagedBytes = [...uploads.values()].reduce((total,file)=>total+file.body.length,0);
  const limit = ((stagedBytes+21)/1_000_000_000).toFixed(9);
  await assert.rejects(publishEpisode(job, {...env,MEDIA_MAX_STORAGE_GB:limit}),
    /would exceed MEDIA_MAX_STORAGE_GB/);
  assert.equal(uploads.size,files);
  assert.equal(listed,2);
  assert.equal(leases,0);
});
