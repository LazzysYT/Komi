import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import cron from 'node-cron';
import { buildMultiVoiceHls } from './build-multi-voice-hls.mjs';

export { buildMultiVoiceHls };

const providerVoice = [{ studio_name: 'AniLibria', lang: 'ru', is_default: true }];
const manifestContentType = 'application/vnd.apple.mpegurl';
const qualityProfiles = [
  { legacy: 'sd', current: 'hls_480', size: '854x480', bandwidth: 1600000 },
  { legacy: 'hd', current: 'hls_720', size: '1280x720', bandwidth: 3200000 },
  { legacy: 'fhd', current: 'hls_1080', size: '1920x1080', bandwidth: 6200000 },
];

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function httpUrl(value, base) {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function openingColumns(opening) {
  const [start, end] = Array.isArray(opening) ? opening : [opening?.start, opening?.stop];
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start)
      || !Number.isFinite(end) || start < 0 || end <= start || end > 2147483647) {
    return { op_start: null, op_end: null };
  }
  return { op_start: Math.floor(start), op_end: Math.ceil(end) };
}

export function normalizeRelease(release, legacy) {
  const origin = httpUrl(release.player?.host?.replace(/^(?!https?:|\/\/)/i, 'https://'), 'https://api.anilibria.tv');
  const episodes = legacy ? Object.values(release.player?.list ?? {}) : (release.episodes ?? []);
  return {
    releaseId: positiveId(release.id),
    shikimoriId: positiveId(legacy ? release.shikimori_id : release.shikimori?.id),
    episodes: episodes.flatMap((episode) => {
      const number = positiveId(legacy ? episode.episode : episode.ordinal);
      const variants = qualityProfiles.flatMap((profile) => {
        const url = httpUrl(legacy ? episode.hls?.[profile.legacy] : episode[profile.current], origin?.href);
        return url && url.pathname.toLowerCase().endsWith('.m3u8') ? [{ ...profile, url: url.href }] : [];
      });
      if (!number || !variants.length) return [];
      return [{ number, variants, ...openingColumns(legacy ? episode.skips?.opening : episode.opening) }];
    }),
  };
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in the worker environment`);
  return value;
}

function createWorker({diskRequired = false} = {}) {
  const supabase = createClient(required('SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  if (!diskRequired && !process.env.VITE_MEDIA_CDN_URL?.trim() && !process.env.MEDIA_OUTPUT_ROOT?.trim()) {
    return { supabase, bucket: process.env.SUPABASE_STREAMS_BUCKET?.trim() || 'komi-stream-manifests' };
  }
  const cdn = httpUrl(required('VITE_MEDIA_CDN_URL'));
  if (!cdn || cdn.search || cdn.hash) throw new Error('VITE_MEDIA_CDN_URL must be an HTTP(S) base URL');
  cdn.pathname = `${cdn.pathname.replace(/\/+$/, '')}/`;
  const root = resolve(required('MEDIA_OUTPUT_ROOT'));
  return { supabase, cdn, root };
}

async function getJson(base, route, query = {}) {
  const url = new URL(route, `${base.replace(/\/+$/, '')}/`);
  url.search = new URLSearchParams(query).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) {
    const error = new Error(`AniLibria ${url.pathname} responded HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function catalogConfig() {
  const table = process.env.ANIME_CATALOG_TABLE || 'anime_catalog';
  const id = process.env.ANIME_CATALOG_ID_COLUMN || 'shikimori_id';
  const shikimori = process.env.ANIME_CATALOG_SHIKIMORI_COLUMN || 'shikimori_id';
  const provider = process.env.ANIME_CATALOG_ANILIBRIA_ID_COLUMN || null;
  if ([table, id, shikimori, provider].filter(Boolean).some((name) => !/^[a-z_][a-z0-9_]*$/i.test(name))) {
    throw new Error('Catalog table and column names must be SQL identifiers');
  }
  return { table, id, shikimori, provider };
}

async function findAnime(supabase, catalog, release) {
  const { table, id, shikimori, provider } = catalog;
  const field = release.shikimoriId ? shikimori : provider;
  const value = release.shikimoriId ?? release.releaseId;
  if (!field || !value) return null;
  const columns = [...new Set([id, shikimori])].join(',');
  const { data, error } = await supabase.from(table).select(columns).eq(field, value).maybeSingle();
  if (error) throw new Error(`Catalog lookup ${field}=${value}: ${error.message}`);
  if (!data || data[id] == null) return null;
  return { animeId: String(data[id]), shikimoriId: positiveId(data[shikimori]) };
}

function makeProviderMaster(variants) {
  return ['#EXTM3U', '#EXT-X-VERSION:3', ...variants.flatMap(({ size, bandwidth, url }) => [
    `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},RESOLUTION=${size}`, url,
  ]), ''].join('\n');
}

function contentHash(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 24);
}

async function prepareBucket(worker) {
  const storage = worker.supabase.storage;
  let {data, error} = await storage.getBucket(worker.bucket);
  if (error && (Number(error.statusCode ?? error.status) === 404 || /bucket not found/i.test(error.message))) {
    const result = await storage.createBucket(worker.bucket, {
      public: true, allowedMimeTypes: [manifestContentType], fileSizeLimit: 16384,
    });
    if (result.error && !/already exists/i.test(result.error.message))
      throw new Error(`Cannot create the stream manifest bucket: ${result.error.message}`);
    ({data, error} = await storage.getBucket(worker.bucket));
  }
  if (error) throw new Error(`Cannot access the stream manifest bucket: ${error.message}`);
  if (data?.public !== true) throw new Error('The stream manifest bucket must have public downloads enabled');
}

function masterUrl(worker, relative) {
  if (worker.bucket) return worker.supabase.storage.from(worker.bucket).getPublicUrl(relative).data.publicUrl;
  return new URL(relative, worker.cdn).href;
}

async function writeMaster(worker, relative, body) {
  if (worker.bucket) {
    const {error} = await worker.supabase.storage.from(worker.bucket).upload(relative, Buffer.from(body), {
      contentType: manifestContentType, cacheControl: '31536000', upsert: false,
    });
    if (error && Number(error.statusCode ?? error.status) !== 409 && error.error !== 'Duplicate' &&
        !/resource already exists/i.test(error.message)) {
      throw new Error(`Cannot publish the stream manifest: ${error.message}`);
    }
    return;
  }
  const path = resolve(worker.root, relative);
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, body, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function publish(supabase, episode, voices) {
  const { data, error } = await supabase.rpc('publish_anime_episode', { p_episode: episode, p_voices: voices });
  if (error) throw new Error(`Episode ${episode.anime_id}/${episode.episode_number}: ${error.message}`);
  return data;
}

async function legacyUpdates(base, limit) {
  const result = await getJson(base, 'title/updates', { limit, playlist_type: 'array' });
  const releases = Array.isArray(result) ? result : result?.list;
  if (!Array.isArray(releases)) throw new Error('Unexpected AniLibria v3 update response');
  return releases.map((release) => normalizeRelease(release, true));
}

async function currentUpdates(base, limit) {
  const result = await getJson(base, 'anime/releases/latest', { limit });
  if (!Array.isArray(result)) throw new Error('Unexpected AniLiberty v1 update response');
  return result.map((release) => ({
    ...normalizeRelease(release, false),
    load: async () => normalizeRelease(await getJson(base, `anime/releases/${release.id}`), false),
  })).filter((release) => release.releaseId);
}

let legacyRetired = false;

export async function syncAnimeStreams(worker = createWorker()) {
  const mode = process.env.ANILIBRIA_API_MODE || 'v1';
  const legacyBase = process.env.ANILIBRIA_API_URL || 'https://api.anilibria.tv/v3/';
  const currentBase = process.env.ANILIBRIA_V1_API_URL || 'https://api.anilibria.app/api/v1/';
  const limit = positiveId(process.env.ANILIBRIA_SYNC_LIMIT || 12);
  if (!limit || !['auto', 'v3', 'v1'].includes(mode)) throw new Error('Invalid AniLibria source configuration');
  const catalog = catalogConfig();

  let releases;
  if (mode === 'v3' || (mode === 'auto' && !legacyRetired)) {
    try {
      releases = await legacyUpdates(legacyBase, limit);
      if (mode === 'auto' && !catalog.provider && !releases.some((release) => release.shikimoriId)) releases = null;
    } catch (error) {
      if (mode === 'v3') throw error;
      legacyRetired = error.status === 410;
      console.warn(`${error.message}. Switching to AniLiberty v1.`);
    }
  }
  releases ??= await currentUpdates(currentBase, limit);
  if (worker.bucket) await prepareBucket(worker);

  const stats = { matched: 0, published: 0, unchanged: 0, protected: 0 };
  const errors = [];
  for (const release of releases) {
    try {
      const siteAnime = await findAnime(worker.supabase, catalog, release);
      if (!siteAnime) continue;
      stats.matched++;
      const { episodes } = release.load ? await release.load() : release;
      const {data: current, error} = await worker.supabase.from('anime_episodes')
        .select('episode_number,master_m3u8_url,op_start,op_end,source_type,episode_voices(studio_name,lang,is_default)')
        .eq('anime_id', siteAnime.animeId);
      if (error) throw new Error(`Cannot read episodes for ${siteAnime.animeId}: ${error.message}`);
      const existing = new Map((current ?? []).map(row => [row.episode_number, row]));
      for (const { number, variants, op_start, op_end } of episodes) {
        const previous = existing.get(number);
        if (previous?.source_type === 'self_hosted' && previous.master_m3u8_url) {
          stats.protected++;
          continue;
        }
        const body = makeProviderMaster(variants);
        const relative = `anilibria/${contentHash(siteAnime.animeId)}/${number}/${contentHash(body)}/master.m3u8`;
        const master = masterUrl(worker, relative);
        const previousVoices = previous?.episode_voices ?? [];
        const [voice] = previousVoices;
        if (worker.bucket && previous?.source_type === 'anilibria' && previous.master_m3u8_url === master &&
            previous.op_start === op_start && previous.op_end === op_end && previousVoices.length === 1 &&
            voice?.studio_name === 'AniLibria' && voice.lang === 'ru' && voice.is_default) {
          stats.unchanged++;
          continue;
        }
        await writeMaster(worker, relative, body);
        const id = await publish(worker.supabase, {
          anime_id: siteAnime.animeId, shikimori_id: siteAnime.shikimoriId,
          episode_number: number, master_m3u8_url: master, op_start, op_end, source_type: 'anilibria',
        }, providerVoice);
        stats[id ? 'published' : 'protected']++;
      }
    } catch (error) {
      errors.push(error);
      console.error(error.message);
    }
  }
  console.info('AniLibria synchronization', stats);
  if (errors.length) throw new AggregateError(errors, `Failed to sync ${errors.length} release(s)`);
  return stats;
}

export async function buildAndPublishEpisode(job, worker = createWorker({ diskRequired: true })) {
  const { animeId, shikimoriId, episodeNumber, videoPath, voices, opening } = job;
  const number = positiveId(episodeNumber);
  const id = positiveId(animeId);
  if (!id || !number) throw new Error('A catalog animeId and positive episodeNumber are required');
  const relative = `self-hosted/${contentHash(String(id))}/${number}/${randomUUID()}`;
  const result = await buildMultiVoiceHls({ videoPath, voices, outputDir: resolve(worker.root, relative) });
  const master = new URL(`${relative}/master.m3u8`, worker.cdn).href;
  const publishedId = await publish(worker.supabase, {
    anime_id: id, shikimori_id: positiveId(shikimoriId), episode_number: number,
    master_m3u8_url: master, source_type: 'self_hosted',
    ...(opening === undefined ? {} : openingColumns(opening)),
  }, result.voices);
  return { id: publishedId, master, ...result };
}

async function main([option, file, ...rest]) {
  if (option === '--build' && file && !rest.length) {
    console.info(await buildAndPublishEpisode(JSON.parse(await readFile(file, 'utf8'))));
    return;
  }
  if (file || (option && option !== '--watch' && option !== '--once')) {
    throw new Error('Usage: npm run sync:streams -- [--once | --watch | --build path-to-job.json]');
  }
  if (option !== '--watch') {
    await syncAnimeStreams();
    return;
  }
  const worker = createWorker();
  const schedule = process.env.ANILIBRIA_SYNC_CRON || '*/15 * * * *';
  if (!cron.validate(schedule)) throw new Error('Invalid ANILIBRIA_SYNC_CRON');
  const run = () => syncAnimeStreams(worker).catch((error) => console.error(error.message));
  await run();
  const task = cron.schedule(schedule, run, { noOverlap: true });
  process.once('SIGINT', () => task.stop());
  process.once('SIGTERM', () => task.stop());
}

async function readWorkerEnv() {
  const values = {};
  for (const path of ['.env', '.env.local']) {
    try { Object.assign(values, parseEnv(await readFile(path, 'utf8'))); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  for (const [name, value] of Object.entries(values)) process.env[name] ??= value;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  readWorkerEnv().then(() => main(process.argv.slice(2))).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
