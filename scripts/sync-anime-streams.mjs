import { createHash, randomInt, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs, parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import cron from 'node-cron';
import { buildMultiVoiceHls } from './build-multi-voice-hls.mjs';
import { exactMetadataMatch, providerMetadata, readCatalogMetadata, reconcileSeasonLinks } from './stream-season-match.mjs';

export { buildMultiVoiceHls };

const providerVoice = [{ studio_name: 'AniLibria', lang: 'ru', is_default: true }];
const manifestContentType = 'application/vnd.apple.mpegurl';
const retryableStatuses = new Set([408, 429, 500, 502, 503, 504]);
const defaultBackfillPages = 12;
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

function retryAfterMs(value) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}

export function createProviderReader({ pace = false, interval, request = fetch, wait = sleep } = {}) {
  let nextDelay = 0;
  return async (base, route, query = {}) => {
    const url = new URL(route, `${base.replace(/\/+$/, '')}/`);
    url.search = new URLSearchParams(query).toString();
    const attempts = 4;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (nextDelay) await wait(nextDelay);
      nextDelay = interval ?? (pace ? randomInt(400, 601) : 0);
      try {
        const response = await request(url, { signal: AbortSignal.timeout(12_000) });
        if (response.ok) return await response.json();
        const error = Object.assign(new Error(`AniLibria ${url.pathname} responded HTTP ${response.status}`), {
          status: response.status, retryAfter: retryAfterMs(response.headers.get('retry-after')),
        });
        await response.body?.cancel();
        throw error;
      } catch (error) {
        const transient = retryableStatuses.has(error.status) || (error.status >= 500 && error.status <= 599) ||
          ['TypeError', 'AbortError', 'TimeoutError'].includes(error.name);
        if (!transient || attempt + 1 === attempts) throw error;
        nextDelay = Math.max(nextDelay, error.retryAfter || 0, 750 * 2 ** attempt + randomInt(0, 251));
        console.warn(`AniLibria ${url.pathname}: ${error.status ?? error.name}, retry in ${Math.ceil(nextDelay)} ms`);
      }
    }
  };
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

async function legacyUpdates(getJson, base, limit) {
  const result = await getJson(base, 'title/updates', { limit, playlist_type: 'array' });
  const releases = Array.isArray(result) ? result : result?.list;
  if (!Array.isArray(releases)) throw new Error('Unexpected AniLibria v3 update response');
  return releases.map((release) => normalizeRelease(release, true));
}

async function currentUpdates(getJson, base, limit) {
  const result = await getJson(base, 'anime/releases/latest', { limit });
  if (!Array.isArray(result)) throw new Error('Unexpected AniLiberty v1 update response');
  return playableReleases(result, getJson, base);
}

async function dueReleases(supabase, getJson, base) {
  const {data: jobs, error} = await supabase.rpc('stream_resolution_due');
  if (error) throw new Error(`Read due catalogue releases: ${error.message}`);
  const releases = [];
  const checked = [];
  for (const job of jobs || []) {
    for (const name of [...new Set(job.names.map(name => name.trim()).filter(Boolean))].slice(0, 3)) {
      const result = await getJson(base, 'app/search/releases', {query: name});
      if (!Array.isArray(result)) throw new Error('Unexpected AniLiberty search response');
      const exact = playableReleases(result, getJson, base)
        .find(release => release.shikimoriId === positiveId(job.anime_id));
      if (exact) {
        releases.push(exact);
        break;
      }
    }
    checked.push(job);
  }
  return {releases, checked};
}

function playableReleases(releases, getJson, base) {
  return releases.filter(release => !release.is_blocked_by_copyrights && !release.is_blocked_by_geo).map((release) => ({
    ...normalizeRelease(release, false),
    metadata: release,
    load: async () => normalizeRelease(await getJson(base, `anime/releases/${release.id}`), false),
  })).filter((release) => release.releaseId);
}

async function* popularUpdates(getJson, base, pages, fullCatalog) {
  const seen = new Set();
  for (let page = 1; page <= pages; page++) {
    const result = await getJson(base, 'anime/catalog/releases', fullCatalog ? {page} : { page, 'f[sorting]': 'RATING_DESC' });
    if (!Array.isArray(result?.data)) throw new Error(`Unexpected AniLiberty catalog response on page ${page}`);
    if (!result.data.length) return;
    const total = Number(result.meta?.pagination?.total_pages);
    if (fullCatalog && (!Number.isSafeInteger(total) || total < page))
      throw new Error(`Missing AniLiberty pagination metadata on page ${page}`);
    for (const release of playableReleases(result.data, getJson, base)) {
      if (seen.has(release.releaseId)) continue;
      seen.add(release.releaseId);
      yield release;
    }
    console.info(`AniLiberty ${fullCatalog ? 'catalog' : 'backfill'}: processed page ${page}/${Math.min(total || pages, pages)}`);
    if (page >= total) return;
  }
}

async function publishProviderEpisode(worker, siteAnime, { number, variants, op_start, op_end }, previous) {
  if (previous?.source_type === 'external_hls' || previous?.episode_voices?.some(v=>v.lang==='uk') || previous?.source_type === 'self_hosted') return 'protected';
  const body = makeProviderMaster(variants);
  const relative = `anilibria/${contentHash(siteAnime.animeId)}/${number}/${contentHash(body)}/master.m3u8`;
  const master = masterUrl(worker, relative);
  const previousVoices = previous?.episode_voices ?? [];
  const [voice] = previousVoices;
  if (worker.bucket && previous?.source_type === 'anilibria' && previous.master_m3u8_url === master &&
      previous.op_start === op_start && previous.op_end === op_end && previousVoices.length === 1 &&
      voice?.studio_name === 'AniLibria' && voice.lang === 'ru' && voice.is_default) {
    return 'unchanged';
  }
  await writeMaster(worker, relative, body);
  const id = await publish(worker.supabase, {
    anime_id: siteAnime.animeId, shikimori_id: siteAnime.shikimoriId,
    episode_number: number, master_m3u8_url: master, op_start, op_end, source_type: 'anilibria',
  }, providerVoice);
  return id ? 'published' : 'protected';
}

let legacyRetired = false;

export async function syncAnimeStreams(worker = createWorker(), {
  pages, fullCatalog = false, reconcileOnly = false, missingOnly = false, resolveNew = false,
  getJson = createProviderReader({ pace: !!pages || resolveNew, interval: fullCatalog ? 400 : undefined }),
} = {}) {
  const mode = process.env.ANILIBRIA_API_MODE || 'v1';
  const legacyBase = process.env.ANILIBRIA_API_URL || 'https://api.anilibria.tv/v3/';
  const currentBase = process.env.ANILIBRIA_V1_API_URL || 'https://api.anilibria.app/api/v1/';
  const limit = positiveId(process.env.ANILIBRIA_SYNC_LIMIT || 12);
  const catalogPass = fullCatalog || Boolean(pages);
  if (!catalogPass && (!limit || !['auto', 'v3', 'v1'].includes(mode))) throw new Error('Invalid AniLibria source configuration');
  const catalog = catalogConfig();

  let releases;
  if (!catalogPass && (mode === 'v3' || (mode === 'auto' && !legacyRetired))) {
    try {
      releases = await legacyUpdates(getJson, legacyBase, limit);
      if (mode === 'auto' && !catalog.provider && !releases.some((release) => release.shikimoriId)) releases = null;
    } catch (error) {
      if (mode === 'v3') throw error;
      legacyRetired = error.status === 410;
      console.warn(`${error.message}. Switching to AniLiberty v1.`);
    }
  }
  releases ??= catalogPass ? popularUpdates(getJson, currentBase, fullCatalog ? Infinity : pages, fullCatalog)
    : await currentUpdates(getJson, currentBase, limit);
  const due = resolveNew && !catalogPass && mode !== 'v3'
    ? await dueReleases(worker.supabase, getJson, currentBase) : {releases: [], checked: []};
  if (due.releases.length) {
    releases = [...new Map([...due.releases, ...releases].map(release => [release.releaseId, release])).values()];
  }
  if (worker.bucket) await prepareBucket(worker);
  const seasonCatalog = fullCatalog && !process.env.ANIME_CATALOG_TABLE
    ? await readCatalogMetadata(worker.supabase, {withAliases:missingOnly || resolveNew}) : [];
  const catalogIds = new Set(seasonCatalog.map(row => Number(row.anime_id)));
  const seasonMetadata = [];
  const covered = new Set();
  if (missingOnly) {
    const {data,error} = await worker.supabase.rpc('stream_available_anime_ids');
    if (error) throw new Error(`Read already covered titles: ${error.message}`);
    for (const id of data) covered.add(Number(id));
  }

  const stats = { matched: 0, published: 0, unchanged: 0, protected: 0 };
  const errors = new Map();
  const importedTitles = new Set();
  const batchSize = fullCatalog ? 20 : pages ? 8 : 1;
  function recordError(releaseId, error) {
    if (!errors.has(releaseId)) errors.set(releaseId, []);
    errors.get(releaseId).push(error);
    console.error(`AniLibria release ${releaseId}: ${error.message}`);
  }
  for await (const release of releases) {
    try {
      if (release.metadata && seasonCatalog.length) seasonMetadata.push(providerMetadata(release.metadata));
      if (reconcileOnly && release.shikimoriId) continue;
      if (covered.has(release.shikimoriId)) continue;
      let siteAnime = catalogIds.size && release.shikimoriId
        ? (catalogIds.has(release.shikimoriId) ? {animeId:String(release.shikimoriId),shikimoriId:release.shikimoriId} : null)
        : await findAnime(worker.supabase, catalog, release);
      if (!siteAnime && !release.shikimoriId && seasonCatalog.length && release.metadata) {
        const match = exactMetadataMatch(release.metadata,seasonCatalog);
        if (match) siteAnime = {animeId:String(match.anime_id),shikimoriId:Number(match.anime_id)};
      }
      if (!siteAnime || covered.has(siteAnime.shikimoriId) || (catalogPass && importedTitles.has(siteAnime.animeId))) continue;
      const { episodes } = release.load ? await release.load() : release;
      if (catalogPass && episodes.length) importedTitles.add(siteAnime.animeId);
      stats.matched++;
      const {data: current, error} = await worker.supabase.from('anime_episodes')
        .select('episode_number,master_m3u8_url,op_start,op_end,source_type,episode_voices(studio_name,lang,is_default)')
        .eq('anime_id', siteAnime.animeId);
      if (error) throw new Error(`Cannot read episodes for ${siteAnime.animeId}: ${error.message}`);
      const existing = new Map((current ?? []).map(row => [row.episode_number, row]));
      const distinctEpisodes = [...new Map(episodes.map(episode => [episode.number, episode])).values()];
      for (let start = 0; start < distinctEpisodes.length; start += batchSize) {
        const batch = distinctEpisodes.slice(start, start + batchSize);
        const results = await Promise.allSettled(batch.map(episode =>
          publishProviderEpisode(worker, siteAnime, episode, existing.get(episode.number))));
        for (const result of results) {
          if (result.status === 'fulfilled') stats[result.value]++;
          else recordError(release.releaseId, result.reason);
        }
      }
    } catch (error) {
      recordError(release.releaseId, error);
    }
  }
  if (!errors.size) for (const job of due.checked) {
    const {error} = await worker.supabase.rpc('finish_stream_resolution', {
      p_anime_id:job.anime_id, p_touched_at:job.touched_at,
    });
    if (error) throw new Error(`Finish catalogue resolution ${job.anime_id}: ${error.message}`);
  }
  if (resolveNew) console.info('Catalogue release jobs checked', due.checked.length);
  if (seasonCatalog.length) {
    const {data,error}=await worker.supabase.rpc('stream_available_anime_ids');
    if (error) throw new Error(`Read titles with streams: ${error.message}`);
    await reconcileSeasonLinks(worker.supabase,seasonCatalog,seasonMetadata,new Set(data.map(Number)));
  }
  console.info('AniLibria synchronization', stats);
  if (errors.size) throw new AggregateError([...errors.values()].flat(), `Failed to sync ${errors.size} release(s)`);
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

async function main(args) {
  const { values } = parseArgs({ args, options: {
    once: {type: 'boolean'}, watch: {type: 'boolean'}, build: {type: 'string'},
    backfill: {type: 'boolean'}, 'full-catalog': {type: 'boolean'}, 'reconcile-seasons': {type: 'boolean'},
    'missing-catalog': {type: 'boolean'}, 'seed-queue':{type:'boolean'}, 'feature-dubs':{type:'boolean'}, pages: {type: 'string'},
  } });
  const selections = [values.once, values.watch, values.build !== undefined, values.backfill, values['full-catalog'],
    values['reconcile-seasons'], values['missing-catalog'], values['seed-queue']];
  if (selections.filter(Boolean).length > 1 || (values.pages !== undefined && !values.backfill)) {
    throw new Error('Usage: npm run sync:streams -- [--once | --watch | --build FILE | --backfill [--pages=N] | --full-catalog]');
  }
  if (values['feature-dubs'] && !values['seed-queue'] && !values['full-catalog'])
    throw new Error('--feature-dubs requires --seed-queue or --full-catalog');
  async function seedQueue() {
    const {data,error}=await createWorker().supabase.rpc('seed_popular_stream_requests',{
      p_featured:values['feature-dubs'] ? [16498,38000,40748,44511,52991,58426] : [],
    });
    if (error) throw new Error(`Seed the streams queue: ${error.message}`);
    console.info('Stream requests queued',data?.[0]);
  }
  if (values['seed-queue']) {
    await seedQueue();
    return;
  }
  if (values.build !== undefined) {
    console.info(await buildAndPublishEpisode(JSON.parse(await readFile(values.build, 'utf8'))));
    return;
  }
  if (!values.watch) {
    const pages = values.backfill ? positiveId(values.pages ?? defaultBackfillPages) : undefined;
    if (values.backfill && !pages) throw new Error('--pages must be a positive integer');
    await syncAnimeStreams(undefined, {
      pages, fullCatalog:values['full-catalog'] || values['reconcile-seasons'] || values['missing-catalog'],
      reconcileOnly:values['reconcile-seasons'], missingOnly:values['missing-catalog'], resolveNew:true,
    });
    if (values['full-catalog']) await seedQueue();
    return;
  }
  const worker = createWorker();
  const schedule = process.env.ANILIBRIA_SYNC_CRON || '*/5 * * * *';
  if (!cron.validate(schedule)) throw new Error('Invalid ANILIBRIA_SYNC_CRON');
  const run = () => syncAnimeStreams(worker,{resolveNew:true}).catch((error) => console.error(error.message));
  await run();
  const task = cron.schedule(schedule, run, { noOverlap: true });
  process.once('SIGINT', () => task.stop());
  process.once('SIGTERM', () => task.stop());
}

export async function readWorkerEnv() {
  const values = {};
  for (const path of ['.env', '.env.local']) {
    try { Object.assign(values, parseEnv(await readFile(path, 'utf8'))); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  for (const [name, value] of Object.entries(values)) process.env[name] ??= value;
}

export function runAnimeStreamsCli(args = process.argv.slice(2)) {
  return readWorkerEnv().then(() => main(args)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void runAnimeStreamsCli();
