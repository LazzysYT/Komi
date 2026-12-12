import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { createClient } from '@supabase/supabase-js';
import SftpClient from 'ssh2-sftp-client';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, posix, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { buildMultiVoiceHls } from './build-multi-voice-hls.mjs';
import { readWorkerEnv } from './sync-anime-streams.mjs';

const usage = 'npm run publish:episode -- --shikimori-id ID --anime-id ID --episode N --video FILE '
  + '--voice "Studio:FILE:offsetMs" [--voice ...] [--sub "Label:FILE.ass"] [--op-start SEC --op-end SEC]';
const contentTypes = {
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.m4s': 'video/iso.segment',
  '.mp4': 'video/mp4',
  '.ass': 'text/plain; charset=utf-8',
};

function required(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in the server environment`);
  return value;
}

function integer(value, name, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!/^[+-]?\d+$/.test(value ?? '') || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return Number(value);
}

function namedFile(value) {
  const separator = value.indexOf(':');
  const name = value.slice(0, separator).trim();
  const file = value.slice(separator + 1);
  if (separator < 1 || !name || !file.trim()) throw new Error('Use "Label:FILE" for each track');
  return [name, file];
}

export function parseEpisodeArgs(args) {
  const { values } = parseArgs({ args, options: {
    'shikimori-id': { type: 'string' }, 'anime-id': { type: 'string' },
    episode: { type: 'string' }, video: { type: 'string' },
    voice: { type: 'string', multiple: true, default: [] },
    sub: { type: 'string', multiple: true, default: [] },
    'op-start': { type: 'string' }, 'op-end': { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help) return null;
  if (!values.video || !values.voice.length) throw new Error(usage);
  const episode = {
    anime_id: integer(values['anime-id'], '--anime-id', { min: 1 }),
    shikimori_id: integer(values['shikimori-id'], '--shikimori-id', { min: 1 }),
    episode_number: integer(values.episode, '--episode', { min: 1, max: 2147483647 }),
    source_type: 'self_hosted',
  };
  if (values['op-start'] !== undefined || values['op-end'] !== undefined) {
    episode.op_start = integer(values['op-start'], '--op-start', { max: 2147483646 });
    episode.op_end = integer(values['op-end'], '--op-end', { min: episode.op_start + 1, max: 2147483647 });
  }
  const voices = values.voice.map((value) => {
    const [studio, file] = namedFile(value);
    const offset = /:([+-]?\d+)$/.exec(file);
    const path = offset ? file.slice(0, offset.index) : file;
    if (!path.trim()) throw new Error(`Missing voice file for ${studio}`);
    return { studio, path, offsetMs: offset ? integer(offset[1], 'offsetMs', {
      min: -2147483647, max: 2147483647,
    }) : 0 };
  });
  const labels = new Set();
  const subtitles = values.sub.map((value) => {
    const [label, path] = namedFile(value);
    if (labels.has(label) || extname(path).toLowerCase() !== '.ass') throw new Error('Use a unique label and an .ass subtitle file');
    labels.add(label);
    return { label, path };
  });
  return { episode, videoPath: values.video, voices, subtitles };
}

function endpoint(value, name, allowHttp = false) {
  const url = URL.parse(value);
  if (!url || (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:'))
      || url.username || url.password || url.search || url.hash) {
    throw new Error(`Invalid ${name} URL`);
  }
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/`;
  return url;
}

async function* mediaFiles(root, directory = '') {
  for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
    const file = posix.join(directory, entry.name);
    if (entry.isDirectory()) yield* mediaFiles(root, file);
    else if (entry.isFile() && file !== 'master.m3u8') yield file;
  }
}

function objectStorage(env) {
  const bucket = required(env, 'MEDIA_S3_BUCKET');
  const client = new S3Client({
    endpoint: endpoint(required(env, 'MEDIA_S3_ENDPOINT'), 'MEDIA_S3_ENDPOINT', true).href,
    region: env.MEDIA_S3_REGION?.trim() || 'auto',
    forcePathStyle: true,
    credentials: {
      accessKeyId: required(env, 'MEDIA_S3_ACCESS_KEY'),
      secretAccessKey: required(env, 'MEDIA_S3_SECRET_KEY'),
      sessionToken: env.MEDIA_S3_SESSION_TOKEN?.trim() || undefined,
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });

  return async (root, prefix, files) => {
    async function put(file) {
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: posix.join(prefix, file),
        Body: await readFile(join(root, file)),
        ContentType: contentTypes[extname(file)] || 'application/octet-stream',
        CacheControl: 'public, max-age=31536000, immutable',
      }));
    }
    try {
      for (let index = 0; index < files.length; index += 4) {
        const results = await Promise.allSettled(files.slice(index, index + 4).map(put));
        const failure = results.find(result => result.status === 'rejected');
        if (failure) throw failure.reason;
      }
      await put('master.m3u8');
    } finally {
      client.destroy();
    }
  };
}

function sftpStorage(env) {
  const remoteRoot = env.MEDIA_SFTP_REMOTE_DIR?.trim() || required(env, 'MEDIA_SFTP_REMOTE_ROOT');
  const fingerprint = required(env, 'MEDIA_SFTP_HOST_FINGERPRINT').replace(/^SHA256:/, '').replace(/=+$/, '');
  if (!posix.isAbsolute(remoteRoot) || !/^[A-Za-z0-9+/]{43}$/.test(fingerprint)) {
    throw new Error('Set an absolute MEDIA_SFTP_REMOTE_ROOT and the SSH server SHA256 fingerprint');
  }
  const keyFile = env.MEDIA_SFTP_KEY_PATH?.trim() || env.MEDIA_SFTP_PRIVATE_KEY_PATH?.trim();
  const credentials = {
    host: required(env, 'MEDIA_SFTP_HOST'),
    port: integer(env.MEDIA_SFTP_PORT || '22', 'MEDIA_SFTP_PORT', { min: 1, max: 65535 }),
    username: env.MEDIA_SFTP_USER?.trim() || required(env, 'MEDIA_SFTP_USERNAME'),
    hostVerifier: key => createHash('sha256').update(key).digest('base64').replace(/=+$/, '') === fingerprint,
  };
  if (!keyFile) credentials.password = required(env, 'MEDIA_SFTP_PASSWORD');

  return async (root, prefix, files) => {
    const client = new SftpClient();
    const destination = posix.join(remoteRoot, prefix);
    if (keyFile) {
      credentials.privateKey = await readFile(resolve(keyFile));
      credentials.passphrase = env.MEDIA_SFTP_PRIVATE_KEY_PASSPHRASE;
    }
    await client.connect(credentials);
    const created = new Set();
    try {
      for (const file of [...files, 'master.m3u8']) {
        const remote = posix.join(destination, file);
        const directory = posix.dirname(remote);
        if (!created.has(directory)) {
          await client.mkdir(directory, true);
          created.add(directory);
        }
        await client.put(join(root, file), remote);
      }
    } finally {
      await client.end();
    }
  };
}

async function checkPublicMaster(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
      if (response.ok && (await response.text()).startsWith('#EXTM3U')) return;
      if (!response.ok) await response.body?.cancel();
    } catch (error) {
      if (attempt === 2) throw new Error('Could not reach the published CDN master', { cause: error });
    }
    if (attempt < 2) await sleep(500 * (attempt + 1));
  }
  throw new Error('The uploaded master is not publicly readable from MEDIA_CDN_PUBLIC_URL');
}

export async function publishEpisode(job, env = process.env, { checkMaster = checkPublicMaster } = {}) {
  const cdn = endpoint(required(env, 'MEDIA_CDN_PUBLIC_URL'), 'MEDIA_CDN_PUBLIC_URL');
  const transport = env.MEDIA_UPLOAD_TRANSPORT?.trim() || 's3';
  if (!['s3', 'sftp'].includes(transport)) throw new Error('MEDIA_UPLOAD_TRANSPORT must be s3 or sftp');
  const upload = transport === 'sftp' ? sftpStorage(env) : objectStorage(env);
  const supabase = createClient(required(env, 'SUPABASE_URL'), required(env, 'SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const stage = await mkdtemp(join(tmpdir(), 'komi-multivoice-'));
  const output = join(stage, 'episode');
  const prefix = posix.join('self-hosted', String(job.episode.anime_id), String(job.episode.episode_number), randomUUID());
  const master = new URL(`${prefix}/master.m3u8`, cdn).href;
  try {
    const built = await buildMultiVoiceHls({ videoPath: job.videoPath, voices: job.voices, outputDir: output });
    const subtitles = [];
    for (const [index, subtitle] of job.subtitles.entries()) {
      const file = `subtitles/${index + 1}.ass`;
      await mkdir(join(output, 'subtitles'), { recursive: true });
      await copyFile(subtitle.path, join(output, file));
      subtitles.push({ label: subtitle.label, ass_url: new URL(`${prefix}/${file}`, cdn).href });
    }
    const files = [];
    for await (const file of mediaFiles(output)) files.push(file);
    await upload(output, prefix, files);
    await checkMaster(master);
    const { data, error } = await supabase.rpc('publish_self_hosted_episode', {
      p_episode: { ...job.episode, master_m3u8_url: master },
      p_voices: built.voices,
      p_subtitles: subtitles,
    });
    if (error || !data) throw new Error(`Publish episode failed: ${error?.message ?? 'no id returned'}`);
    return { episodeId: data, master, voices: built.voices.length, subtitles: subtitles.length };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function run(args = process.argv.slice(2)) {
  const job = parseEpisodeArgs(args);
  if (!job) {
    console.log(usage);
    return;
  }
  await readWorkerEnv();
  console.log(await publishEpisode(job));
}
