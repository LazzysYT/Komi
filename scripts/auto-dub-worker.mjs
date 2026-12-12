import {createClient} from '@supabase/supabase-js';
import {XMLParser} from 'fast-xml-parser';
import {createWriteStream} from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable, Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {publishEpisode, storageLimitBytes} from './publish-multivoice.mjs';
import {readWorkerEnv} from './sync-anime-streams.mjs';

const parser = new XMLParser({ignoreAttributes:false, removeNSPrefix:true, processEntities:false, parseTagValue:false});
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const positiveInteger = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const indexLimit = 2_000_000;

function httpsUrl(input) {
  const url = URL.parse(input);
  if (!url || url.protocol !== 'https:' || url.username || url.password) throw new Error('Dub sources require HTTPS URLs');
  return url;
}

export function feedSettings(value) {
  if (!value?.trim()) return [];
  const config = JSON.parse(value);
  if (!Array.isArray(config) || config.length > 32) throw new Error('MEDIA_DUB_FEEDS must be an array of up to 32 sources');
  return config.map(entry => {
    const url = httpsUrl(entry.url);
    const studio = String(entry.studio || '').trim();
    if (!['audio','video'].includes(entry.kind) || (entry.kind === 'audio' && (!studio || studio.length > 100))) {
      throw new Error('Dub sources need a video/audio kind and a studio name for audio');
    }
    const origins = new Set([url.origin, ...list(entry.origins).map(origin => httpsUrl(origin).origin)]);
    return {url, studio, kind:entry.kind, origins};
  });
}

export function feedAssets(body, feed) {
  const source = body.trimStart();
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Markup declarations are unavailable in media indexes');
  const index = source.startsWith('<') ? parser.parse(source)?.rss?.channel : JSON.parse(source);
  if (!index || (!source.startsWith('<') && !Array.isArray(index.items))) throw new Error('Unsupported media index');
  const items = list(index.items ?? index.item);
  return items.flatMap(item => {
    const enclosure = list(item.enclosure).find(media => String(media?.['@_type'] || '').startsWith(feed.kind + '/'));
    const sourceUrl = item.url || enclosure?.['@_url'];
    const idLink = String(item.link || '').match(/^https:\/\/(?:www\.)?shikimori\.(?:one|me)\/animes\/(\d+)(?:[-/?#]|$)/i);
    const animeId = positiveInteger(item.shikimori_id ?? item.shikimoriId ?? idLink?.[1]);
    const episode = positiveInteger(item.episode);
    const offsetMs = Number(item.offset_ms ?? item.offsetMs ?? 0);
    if (typeof sourceUrl !== 'string' || !animeId || !episode || episode > 2147483647 ||
        !Number.isSafeInteger(offsetMs) || Math.abs(offsetMs) > 600_000) return [];
    const url = URL.parse(sourceUrl,feed.url);
    if (!url || !feed.origins.has(url.origin) || url.username || url.password) return [];
    return [{animeId, episode, url, kind:feed.kind, studio:feed.studio, offsetMs}];
  });
}

async function response(url, timeout) {
  const result = await fetch(url, {redirect:'error',signal:AbortSignal.timeout(timeout)});
  if (!result.ok || !result.body) {
    await result.body?.cancel();
    throw new Error(`Media source returned HTTP ${result.status}`);
  }
  return result;
}

async function readIndex(feed) {
  const result = await response(feed.url,30_000);
  const decoder = new TextDecoder();
  let body = '';
  let size = 0;
  for await (const chunk of result.body) {
    size += chunk.byteLength;
    if (size > indexLimit) throw new Error('Media index exceeds two MB');
    body += decoder.decode(chunk,{stream:true});
  }
  return feedAssets(body + decoder.decode(),feed);
}

export function availableEpisodes(assets, animeIds) {
  const editions = new Map();
  for (const asset of assets) {
    if (!animeIds.has(asset.animeId)) continue;
    const key = asset.animeId + ':' + asset.episode;
    if (!editions.has(key)) editions.set(key,{animeId:asset.animeId,episode:asset.episode,video:null,voices:new Map()});
    const edition = editions.get(key);
    if (asset.kind === 'video') edition.video ||= asset;
    else if (!edition.voices.has(asset.studio.toLocaleLowerCase('ru'))) edition.voices.set(asset.studio.toLocaleLowerCase('ru'), asset);
  }
  return [...editions.values()].filter(edition => edition.video && edition.voices.size >= 2)
    .sort((a,b) => a.animeId-b.animeId || a.episode-b.episode);
}

async function download(asset, path, budget) {
  const result = await response(asset.url,20*60*1000);
  if (Number(result.headers.get('content-length')) > budget.remaining) {
    await result.body.cancel();
    throw new Error('Dub source exceeds the remaining download budget');
  }
  const meter = new Transform({transform(chunk, _encoding, next) {
    budget.remaining -= chunk.byteLength;
    next(budget.remaining < 0 ? new Error('Dub sources exceed the episode download budget') : null,chunk);
  }});
  await pipeline(Readable.fromWeb(result.body),meter,createWriteStream(path,{flags:'wx'}));
}

async function publishEdition(supabase, edition, env) {
  const {data:episode,error} = await supabase.from('anime_episodes')
    .select('source_type,op_start,op_end').eq('anime_id',edition.animeId).eq('episode_number',edition.episode).maybeSingle();
  if (error) throw new Error('Could not read the existing episode', {cause:error});
  if (episode?.source_type === 'self_hosted') return false;
  const folder = await mkdtemp(join(tmpdir(),'komi-auto-dub-'));
  try {
    const budget = {remaining:storageLimitBytes(env)};
    const videoPath = join(folder,'video');
    await download(edition.video,videoPath,budget);
    const voices = [];
    for (const voice of edition.voices.values()) {
      const path = join(folder,'audio-'+voices.length);
      await download(voice,path,budget);
      voices.push({studio:voice.studio,path,offsetMs:voice.offsetMs});
    }
    const payload = {anime_id:edition.animeId,shikimori_id:edition.animeId,episode_number:edition.episode,source_type:'self_hosted'};
    if (episode?.op_start != null && episode?.op_end != null) {
      payload.op_start = episode.op_start;
      payload.op_end = episode.op_end;
    }
    const published = await publishEpisode({episode:payload,videoPath,voices,subtitles:[]},env,{protectSelfHosted:true});
    return !published.skipped;
  } finally {
    await rm(folder,{recursive:true,force:true});
  }
}

export async function run() {
  await readWorkerEnv();
  const env = {...process.env,MEDIA_S3_BUCKET:process.env.MEDIA_S3_BUCKET || 'komi-self-hosted',MEDIA_UPLOAD_TRANSPORT:'s3'};
  const feeds = feedSettings(env.MEDIA_DUB_FEEDS);
  if (!feeds.length) {
    console.log('No media feeds configured; dub requests remain queued.');
    return;
  }
  if (env.MEDIA_S3_BUCKET !== 'komi-self-hosted') throw new Error('Auto dubs require the komi-self-hosted bucket');
  for (const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','MEDIA_S3_ENDPOINT','MEDIA_S3_ACCESS_KEY','MEDIA_S3_SECRET_KEY','MEDIA_CDN_PUBLIC_URL']) {
    if (!env[key]?.trim()) throw new Error(`Set ${key} for auto dubs`);
  }
  storageLimitBytes(env);
  const assets = (await Promise.all(feeds.map(readIndex))).flat();
  const supabase = createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  });
  for (let index=0; index<5; index++) {
    const {data,error} = await supabase.rpc('claim_stream_request');
    if (error) throw new Error('Could not claim a dub request',{cause:error});
    const request = data?.[0];
    if (!request) break;
    const {data:links,error:linkError} = await supabase.from('stream_season_links').select('stream_anime_id').eq('anime_id',request.shikimori_id);
    if (linkError) throw new Error('Could not read season links',{cause:linkError});
    const ids = new Set([Number(request.shikimori_id), ...links.map(link => Number(link.stream_anime_id))]);
    const editions = availableEpisodes(assets,ids);
    let published = 0;
    let more = false;
    for (const edition of editions) {
      if (published === 3) {
        more = true;
        break;
      }
      if (await publishEdition(supabase,edition,env)) published++;
    }
    const status = more ? 'pending' : editions.length ? 'completed' : 'unavailable';
    const {error:updateError} = await supabase.from('stream_priority_queue')
      .update({status,updated_at:new Date().toISOString()}).eq('shikimori_id',request.shikimori_id)
      .eq('status','processing').eq('updated_at',request.updated_at);
    if (updateError) throw new Error('Could not update dub request status',{cause:updateError});
    console.log(`Dub request ${request.shikimori_id}: ${status}, published ${published} episodes`);
    if (more) break;
  }
}
