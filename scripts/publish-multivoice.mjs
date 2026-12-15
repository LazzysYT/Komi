import { S3Client, PutObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { createClient } from '@supabase/supabase-js';
import SftpClient from 'ssh2-sftp-client';
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, posix, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { buildMultiVoiceHls } from './build-multi-voice-hls.mjs';
import { readWorkerEnv } from './sync-anime-streams.mjs';
import {listMediaObjects,managedMediaPrefix,rotateDubStorage} from './dub-storage-rotation.mjs';
import {streamLanguage,studioLanguage} from './stream-track-language.mjs';

const usage = 'npm run publish:episode -- --shikimori-id ID --anime-id ID --episode N --video FILE '
  + '--voice "Studio[@uk|ru|ja]:FILE:offsetMs" [--voice ...] [--sub "Label[@uk|ru|ja]:FILE.ass"] [--op-start SEC --op-end SEC]';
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
  const suffix = /^(.+)@([a-z]{2,3})$/i.exec(name);
  const language = suffix ? streamLanguage(suffix[2]) : studioLanguage(name);
  if (suffix && !language) throw new Error('Track language must be uk, ru or ja');
  return [suffix ? suffix[1].trim() : name, file, language];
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
    const [studio, file, lang] = namedFile(value);
    const offset = /:([+-]?\d+)$/.exec(file);
    const path = offset ? file.slice(0, offset.index) : file;
    if (!path.trim()) throw new Error(`Missing voice file for ${studio}`);
    return { studio, path, ...(lang ? {lang} : {}), offsetMs: offset ? integer(offset[1], 'offsetMs', {
      min: -2147483647, max: 2147483647,
    }) : 0 };
  });
  const labels = new Set();
  const subtitles = values.sub.map((value) => {
    const [label, path, lang] = namedFile(value);
    if (labels.has(label) || extname(path).toLowerCase() !== '.ass') throw new Error('Use a unique label and an .ass subtitle file');
    labels.add(label);
    return { label, path, ...(lang ? {lang} : {}) };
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

const managedStorageLimit = 850_000_000;
const r2StorageLimit = 9_000_000_000;

export function r2Storage(env) {
  try {
    const url=new URL(env.MEDIA_S3_ENDPOINT);
    return url.protocol==='https:' && !url.username && !url.password && !url.port && !url.search && !url.hash &&
      url.pathname==='/' && /^[a-f0-9]{32}(\.(eu|fedramp))?\.r2\.cloudflarestorage\.com$/.test(url.hostname);
  } catch { return false; }
}

export function storageLimitBytes(env) {
  const cap = r2Storage(env) ? r2StorageLimit :
    env.MEDIA_S3_BUCKET === 'komi-self-hosted' ? managedStorageLimit : null;
  const raw = env.MEDIA_MAX_STORAGE_GB?.trim();
  if (!raw) return cap;
  const bytes = Math.floor(Number(raw) * 1_000_000_000);
  if (!Number.isSafeInteger(bytes) || bytes < 1) throw new Error('MEDIA_MAX_STORAGE_GB must be a positive storage limit');
  return cap === null ? bytes : Math.min(bytes,cap);
}

export class MediaStorageCapacityError extends Error {
  name = 'MediaStorageCapacityError';
}

export function assertStorageWithinLimit(objects,limit) {
  const used = [...objects.values()].reduce((total,size)=>total+size,0);
  if (used > limit) throw new MediaStorageCapacityError(`Media bucket is already over its storage cap (${used} > ${limit} bytes); no automatic eviction performed.`);
}

function createMediaClient(env) {
  const s3 = endpoint(required(env, 'MEDIA_S3_ENDPOINT'), 'MEDIA_S3_ENDPOINT', true);
  const accessKeyId = required(env, 'MEDIA_S3_ACCESS_KEY');
  const dbHostname = URL.parse(env.SUPABASE_URL)?.hostname;
  const projectRef = dbHostname?.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
  const supabaseSession = projectRef && accessKeyId === projectRef && s3.origin === `https://${projectRef}.storage.supabase.co`
    && s3.pathname === '/storage/v1/s3/';
  return new S3Client({
    endpoint: s3.href,
    region: env.MEDIA_S3_REGION?.trim() || (supabaseSession ? 'eu-central-1' : 'auto'),
    forcePathStyle: true,
    credentials: {
      accessKeyId,
      secretAccessKey: required(env, 'MEDIA_S3_SECRET_KEY'),
      sessionToken: env.MEDIA_S3_SESSION_TOKEN?.trim() || (supabaseSession ? env.SUPABASE_SERVICE_ROLE_KEY : undefined),
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

export async function checkMediaStorage(env) {
  const bucket = required(env,'MEDIA_S3_BUCKET');
  const client = createMediaClient(env);
  try {
    const limit = storageLimitBytes(env);
    const abortSignal = AbortSignal.timeout(15000);
    if (limit === null) await client.send(new ListObjectsV2Command({Bucket:bucket,MaxKeys:1}),{abortSignal});
    else assertStorageWithinLimit(await listMediaObjects(client,bucket,abortSignal),limit);
  } finally {
    client.destroy();
  }
}

function objectStorage(env, supabase, cdn, rotateStorage, expectedMaster) {
  const bucket = required(env,'MEDIA_S3_BUCKET');
  const limit = storageLimitBytes(env);
  const client = createMediaClient(env);
  return async (root, prefix, files, { beforeUpload, afterUpload }) => {
    const leaseId = randomUUID();
    const leaseArgs = {p_bucket:bucket, p_lease_id:leaseId};
    const abortSignal = AbortSignal.timeout(60 * 60 * 1000);
    let leased = false;
    async function put(file) {
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: posix.join(prefix, file),
        Body: await readFile(join(root, file)),
        ContentType: contentTypes[extname(file)] || 'application/octet-stream',
        CacheControl: 'public, max-age=31536000, immutable',
      }), { abortSignal });
    }
    try {
      if (limit !== null) {
        const {data, error} = await supabase.rpc('acquire_media_upload_slot', leaseArgs);
        if (error) throw new Error('Could not reserve upload quota', {cause:error});
        if (!data) throw new Error('Another media publisher is using the bucket');
        leased = true;
      }
      if (!await beforeUpload()) return { skipped:true };
      if (limit !== null) {
        let incoming = 0;
        for (const file of [...files,'master.m3u8']) incoming += (await stat(join(root,file))).size;
        if (incoming > limit) throw new MediaStorageCapacityError('This episode would exceed MEDIA_MAX_STORAGE_GB');
        const objects = await listMediaObjects(client,bucket,abortSignal);
        if (bucket === 'komi-self-hosted') assertStorageWithinLimit(objects,limit);
        // The original rotation candidate list can remove the only
        // playable copy. R2 remains fail-closed until it has an atomically
        // selected and verified external replacement for each eviction.
        if (rotateStorage && bucket === 'komi-self-hosted' && !r2Storage(env)) {
          await rotateDubStorage({client,supabase,bucket,cdn,leaseId,abortSignal,keepMaster:expectedMaster},objects,incoming,limit);
        }
        if ([...objects.values()].reduce((total,size)=>total+size,incoming) > limit)
          throw new MediaStorageCapacityError('This episode would exceed MEDIA_MAX_STORAGE_GB');
      }
      for (let index = 0; index < files.length; index += 4) {
        const results = await Promise.allSettled(files.slice(index, index + 4).map(put));
        const failure = results.find(result => result.status === 'rejected');
        if (failure) throw failure.reason;
      }
      await put('master.m3u8');
      return await afterUpload();
    } finally {
      client.destroy();
      if (leased) {
        const {error} = await supabase.rpc('release_media_upload_slot', leaseArgs);
        if (error) console.warn('The media upload lease will expire automatically');
      }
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

export async function appendR2Voices(supabase, rows, master) {
  const {data,error}=await supabase.from('episode_voices')
    .upsert(rows,{onConflict:'episode_id,studio_name,lang',ignoreDuplicates:true})
    .select('stream_url');
  if (error || !Array.isArray(data)) throw new Error('Cannot verify appended R2 voices',{cause:error});
  // Another worker may win the same unique key between preflight and this
  // upsert. Its existing URL does not count as our newly published package.
  return data.filter(row=>row.stream_url===master).length;
}

export async function publishEpisode(job, env = process.env, {
  checkMaster = checkPublicMaster,protectSelfHosted = false,rotateStorage = false,expectedMaster,
} = {}) {
  const cdn = endpoint(required(env, 'MEDIA_CDN_PUBLIC_URL'), 'MEDIA_CDN_PUBLIC_URL');
  const transport = env.MEDIA_UPLOAD_TRANSPORT?.trim() || 's3';
  if (!['s3', 'sftp'].includes(transport)) throw new Error('MEDIA_UPLOAD_TRANSPORT must be s3 or sftp');
  const supabase = createClient(required(env, 'SUPABASE_URL'), required(env, 'SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const upload = transport === 'sftp' ? sftpStorage(env) : objectStorage(env,supabase,cdn,rotateStorage,expectedMaster);
  const stage = await mkdtemp(join(tmpdir(), 'komi-multivoice-'));
  const output = join(stage, 'episode');
  const prefix = posix.join('self-hosted', String(job.episode.anime_id), String(job.episode.episode_number), randomUUID());
  const master = new URL(`${prefix}/master.m3u8`, cdn).href;
  try {
    const built = await buildMultiVoiceHls({ videoPath: job.videoPath, voices: job.voices, outputDir: output, compact: r2Storage(env) });
    const subtitles = [];
    for (const [index, subtitle] of job.subtitles.entries()) {
      const file = `subtitles/${index + 1}.ass`;
      await mkdir(join(output, 'subtitles'), { recursive: true });
      await copyFile(subtitle.path, join(output, file));
      subtitles.push({ label: subtitle.label, ass_url: new URL(`${prefix}/${file}`, cdn).href,
        ...(subtitle.lang ? {lang:subtitle.lang} : {}) });
    }
    const files = [];
    for await (const file of mediaFiles(output)) files.push(file);
    const beforeUpload = async () => {
      if (!protectSelfHosted) return true;
      const {data, error} = await supabase.from('anime_episodes').select('source_type,master_m3u8_url')
        .eq('anime_id',job.episode.anime_id).eq('episode_number',job.episode.episode_number).maybeSingle();
      if (error) throw new Error('Could not check the existing source', {cause:error});
      return expectedMaster ? data?.source_type==='self_hosted' && data.master_m3u8_url===expectedMaster :
        data?.source_type !== 'self_hosted';
    };
    const afterUpload = async () => {
      await checkMaster(master);
      if (protectSelfHosted && r2Storage(env)) {
        const {data:existing,error:readError}=await supabase.from('anime_episodes').select('id,source_type')
          .eq('anime_id',job.episode.anime_id).eq('episode_number',job.episode.episode_number).maybeSingle();
        if(readError) throw Error('Cannot verify R2 publication target');
        if(existing?.source_type==='self_hosted') return {skipped:true};
        if(existing){
          const extra=built.voices.filter(v=>v.lang==='uk').map(v=>({episode_id:existing.id,studio_name:v.studio_name,
            lang:'uk',is_default:false,stream_url:master,source_type:'self_hosted'}));
          if(!extra.length) return {skipped:true};
          const inserted=await appendR2Voices(supabase,extra,master);
          if (!inserted) {
            console.warn('The uploaded R2 master was not linked; reconcile its new prefix before any retry:', prefix);
            return {skipped:true,reason:'r2-voice-not-linked'};
          }
          return {episodeId:existing.id,master,voices:inserted,subtitles:0};
        }
      }
      const { data, error } = await supabase.rpc('publish_self_hosted_episode', {
        p_episode: { ...job.episode, master_m3u8_url: master },
        p_voices: built.voices,
        p_subtitles: subtitles,
      });
      if (error || !data) throw new Error(`Publish episode failed: ${error?.message ?? 'no id returned'}`);
      const retired=expectedMaster && managedMediaPrefix(expectedMaster,cdn);
      if (retired && rotateStorage && transport==='s3') {
        const {error:retirementError}=await supabase.from('retired_dub_streams').upsert({
          bucket:env.MEDIA_S3_BUCKET,prefix:retired,retired_at:new Date(Date.now()+6*3600000).toISOString(),
        },{onConflict:'bucket,prefix',ignoreDuplicates:true});
        if (retirementError) console.warn('The previous stream version could not be scheduled for cleanup');
      }
      return { episodeId: data, master, voices: built.voices.length, subtitles: subtitles.length };
    };
    if (transport === 's3') return await upload(output, prefix, files, {beforeUpload, afterUpload});
    if (!await beforeUpload()) return { skipped:true };
    await upload(output, prefix, files);
    return await afterUpload();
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
