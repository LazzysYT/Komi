import {compactBitrateProfile} from './build-multi-voice-hls.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { buildMultiVoiceHls, videoEncodingArgs } from './build-multi-voice-hls.mjs';
import { MediaStorageCapacityError, parseEpisodeArgs, publishEpisode } from './publish-multivoice.mjs';

const exec = promisify(execFile);
const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const run = (args, options = {}) => exec(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
  windowsHide: true, ...options,
});

test('only small, compatible H.264 sources may bypass video encoding', () => {
  const h264 = { codec_name: 'h264', pix_fmt: 'yuv420p' };
  assert.deepEqual(videoEncodingArgs(h264, 250_000_000), ['-c:v', 'copy']);
  const encode = ['-c:v','libx264','-crf','23','-preset','veryfast','-maxrate','2200k','-bufsize','4400k'];
  for (const [video, bytes] of [[h264,250_000_001], [{...h264,pix_fmt:'yuv420p10le'},1000],
    [{...h264,codec_name:'hevc'},1000], [{...h264,codec_name:'vp9'},1000]]) {
    assert.deepEqual(videoEncodingArgs(video, bytes).slice(0, encode.length), encode);
  }
});

test('large H.264 inputs are transcoded by the HLS entry point with alternate audio preserved', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'komi-video-compression-test-'));
  t.after(() => rm(directory, {recursive:true,force:true}));
  const videoPath = join(directory, 'video.mp4');
  const outputDir = join(directory, 'hls');
  const ffprobe = process.env.FFPROBE_PATH || 'ffprobe';
  // Use a known-amplitude pulse: the sine filter's default level is close to the
  // detector threshold after AAC, resampling and channel mixing.
  await run(['-f','lavfi','-i','testsrc2=s=160x90:r=24:d=2',
    '-f','lavfi','-i','aevalsrc=if(between(t\\,0.5\\,1.25)\\,0.55*sin(2*PI*700*t)\\,0):s=48000:d=2',
    '-c:v','libx264','-profile:v','baseline','-pix_fmt','yuv420p','-c:a','aac',videoPath]);
  const probe = async file => JSON.parse((await exec(ffprobe,['-v','error','-select_streams','v:0',
    '-show_entries','stream=codec_name,profile,pix_fmt','-of','json',file])).stdout).streams[0];
  assert.match((await probe(videoPath)).profile,/baseline/i);
  // A valid ignored MP4 free atom provides a sparse >250 MB input without a huge test asset.
  const {size} = await stat(videoPath);
  const totalSize = 250_000_001;
  const padding = Buffer.alloc(8);
  padding.writeUInt32BE(totalSize - size);
  padding.write('free',4);
  const source = await open(videoPath, 'r+');
  try {
    await source.write(padding,0,8,size);
    await source.truncate(totalSize);
  } finally {
    await source.close();
  }
  const built = await buildMultiVoiceHls({videoPath,outputDir,voices:[
    {studio:'Оригинал',path:videoPath,lang:'ja',isDefault:true},
    {studio:'Тестовая озвучка',path:videoPath,lang:'uk',offsetMs:250},
  ]});
  const video = await probe(built.masterPath);
  assert.equal(video.codec_name,'h264');
  assert.equal(video.pix_fmt,'yuv420p');
  assert.doesNotMatch(video.profile,/baseline/i);
  const manifest = await readFile(built.masterPath,'utf8');
  assert.match(manifest,/NAME="Оригинал",LANGUAGE="ja",DEFAULT=YES/);
  assert.match(manifest,/NAME="Тестовая озвучка",LANGUAGE="uk",DEFAULT=NO/);
  const a = await signalStart(join(outputDir,'audio-0','index.m3u8'));
  const b = await signalStart(join(outputDir,'audio-1','index.m3u8'));
  assert.ok(Math.abs(a - .5) < .07, `Default track signal starts at ${a}s instead of 0.5s`);
  assert.ok(Math.abs(b - .75) < .07, `Alternate track signal starts at ${b}s instead of 0.75s`);
  assert.ok(Math.abs(b - a - .25) < .07, `Audio offset lost: ${b-a}s`);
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
  const attemptedStorageRequests = [];
  const server = createServer(async (request, response) => {
    attemptedStorageRequests.push([request.method,request.url]);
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
      assert.ok(['test','komi-self-hosted'].includes(p_bucket));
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

  const beforeManual = attemptedStorageRequests.length;
  const publishedRequests = requests.length;
  await assert.rejects(publishEpisode(job, {...env,MEDIA_S3_BUCKET:'komi-self-hosted',MEDIA_MAX_STORAGE_GB:limit},
    {rotateStorage:false,checkMaster:async()=>assert.fail('Unexpected CDN publication check')}),
    {name:MediaStorageCapacityError.name,message:/would exceed MEDIA_MAX_STORAGE_GB/});
  const manualRequests = attemptedStorageRequests.slice(beforeManual);
  assert.equal(manualRequests.length,3);
  assert.deepEqual(manualRequests.map(([method])=>method),['POST','GET','POST']);
  assert.match(manualRequests[0][1],/acquire_media_upload_slot$/);
  assert.match(manualRequests[1][1],/list-type=2/);
  assert.match(manualRequests[2][1],/release_media_upload_slot$/);
  assert.equal(requests.length,publishedRequests);
  assert.equal(uploads.size,files);
  assert.equal(leases,0);
});


test('R2 compact video budgets all audio renditions for a normal-length episode',()=>{
  const seconds=24*60;
  const pair=compactBitrateProfile(seconds,2), trio=compactBitrateProfile(seconds,3);
  assert.equal(pair.audioKbps,128);
  assert.ok(trio.videoKbps<pair.videoKbps);
  assert.ok((trio.videoKbps+3*trio.audioKbps)*1000*seconds/8<=170_000_000);
  assert.ok(compactBitrateProfile(3600,2).videoKbps<pair.videoKbps);
});
