import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import cron from 'node-cron';
import { buildMultiVoiceHls } from './build-multi-voice-hls.mjs';

export { buildMultiVoiceHls };

const providerVoice = [{ studio_name: 'AniLibria', lang: 'ru', is_default: true }];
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

function createWorker() {
  const supabase = createClient(required('SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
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

async function writeMaster(worker, animeId, episode, body) {
  const relative = `anilibria/${contentHash(animeId)}/${episode}/${contentHash(body)}/master.m3u8`;
  const path = resolve(worker.root, relative);
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, body, { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  return new URL(relative, worker.cdn).href;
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
  const currentBase = process.env.ANILIBRIA_V1_API_URL || 'https://aniliberty.top/api/v1/';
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

  const stats = { matched: 0, published: 0, protected: 0 };
  const errors = [];
  for (const release of releases) {
    try {
      const siteAnime = await findAnime(worker.supabase, catalog, release);
      if (!siteAnime) continue;
      stats.matched++;
      const { episodes } = release.load ? await release.load() : release;
      for (const { number, variants, op_start, op_end } of episodes) {
        const master = await writeMaster(worker, siteAnime.animeId, number, makeProviderMaster(variants));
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

export async function buildAndPublishEpisode(job, worker = createWorker()) {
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
    throw new Error('Usage: npm run sync -- [--once | --watch | --build path-to-job.json]');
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
