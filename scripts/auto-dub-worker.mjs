import {createClient} from '@supabase/supabase-js';
import {XMLParser} from 'fast-xml-parser';
import {createWriteStream} from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable, Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {parseArgs} from 'node:util';
import {HlsVideoInputError} from './build-multi-voice-hls.mjs';
import {r2Storage,checkMediaStorage,MediaStorageCapacityError,publishEpisode} from './publish-multivoice.mjs';
import {readWorkerEnv} from './sync-anime-streams.mjs';
import {downloadTorrent,DubSourceMismatch,DubSourceTemporaryError,findIndexedDubs,findRecentIndexedDubs,findUkrainianDubs,inspectDubMedia} from './dub-release-search.mjs';
import {findRutorDubs} from './dub-rutor-search.mjs';
import {streamLanguage,studioLanguage} from './stream-track-language.mjs';
import {alignDubAudio,extractRussianAss,japaneseAudio,languageSubtitle,matchingDubAudio,mediaDuration,originalStudio} from './dub-media.mjs';

const parser = new XMLParser({ignoreAttributes:false, removeNSPrefix:true, processEntities:false, parseTagValue:false});
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const positiveInteger = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const indexLimit = 2_000_000;
// Temporary inputs can be larger than the final HLS. The uploader still enforces its own bucket limit.
export const editionDownloadLimitBytes = 2_000_000_000;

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
    if (!['audio','video','subtitle'].includes(entry.kind) || (entry.kind === 'audio' && (!studio || studio.length > 100))) {
      throw new Error('Invalid media index type or studio name');
    }
    const origins = new Set([url.origin, ...list(entry.origins).map(origin => httpsUrl(origin).origin)]);
    const lang = streamLanguage(entry.lang) || studioLanguage(studio);
    if (entry.lang && !streamLanguage(entry.lang)) throw new Error('MEDIA_DUB_FEEDS language must be uk, ru or ja');
    return {url, studio, kind:entry.kind, origins, lang};
  });
}

export function feedAssets(body, feed) {
  const source = body.trimStart();
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Markup declarations are unavailable in media indexes');
  const index = source.startsWith('<') ? parser.parse(source)?.rss?.channel : JSON.parse(source);
  if (!index || (!source.startsWith('<') && !Array.isArray(index.items))) throw new Error('Unsupported media index');
  const items = list(index.items ?? index.item);
  return items.flatMap(item => {
    const enclosure = list(item.enclosure).find(media=>feed.kind==='subtitle'
      ? /\.(?:ass|vtt)(?:\?|$)/i.test(media?.['@_url'] || '')
      : String(media?.['@_type'] || '').startsWith(feed.kind+'/'));
    const sourceUrl = item.url || enclosure?.['@_url'];
    const idLink = String(item.link || '').match(/^https:\/\/(?:www\.)?shikimori\.(?:one|me)\/animes\/(\d+)(?:[-/?#]|$)/i);
    const animeId = positiveInteger(item.shikimori_id ?? item.shikimoriId ?? idLink?.[1]);
    const episode = positiveInteger(item.episode);
    const offsetMs = Number(item.offset_ms ?? item.offsetMs ?? 0);
    if (typeof sourceUrl !== 'string' || !animeId || !episode || episode > 2147483647 ||
        !Number.isSafeInteger(offsetMs) || Math.abs(offsetMs) > 600_000) return [];
    const url = URL.parse(sourceUrl,feed.url);
    if (!url || !feed.origins.has(url.origin) || url.username || url.password) return [];
    const edition = item.edition === 'web' || item.edition === 'blu-ray' ? item.edition : null;
    const lang = streamLanguage(item.lang) || feed.lang || (feed.kind==='audio' ? 'ru' : null);
    if (feed.kind==='subtitle' && (!/\.(?:ass|vtt)$/i.test(url.pathname) || !['ru','uk'].includes(lang))) return [];
    return [{animeId, episode, url, kind:feed.kind, studio:feed.studio, offsetMs, edition, lang}];
  });
}

async function response(url, timeout) {
  let result;
  try {
    result = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(timeout)});
  } catch {
    throw new DubSourceTemporaryError(`Media source ${url.hostname} is temporarily unavailable`);
  }
  if (!result.ok || !result.body) {
    await result.body?.cancel();
    throw new DubSourceTemporaryError(`Media source returned HTTP ${result.status}`);
  }
  return result;
}

export async function readIndex(feed) {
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

export function availableEpisodes(assets,animeIds,{includeOriginal=false}={}) {
  const editions = new Map();
  const supplemental = new Map();
  for (const asset of assets) {
    if (!animeIds.has(asset.animeId)) continue;
    if (asset.kind!=='video' && !asset.edition) {
      const key = asset.animeId + ':' + asset.episode;
      if (!supplemental.has(key)) supplemental.set(key,[]);
      supplemental.get(key).push(asset);
    }
    const key = asset.animeId + ':' + asset.episode + ':' + (asset.edition || 'direct');
    if (!editions.has(key)) editions.set(key,{animeId:asset.animeId,episode:asset.episode,video:null,subtitles:new Map(),voices:new Map()});
    const edition = editions.get(key);
    if (asset.kind === 'video') edition.video ||= asset;
    else if (asset.kind === 'subtitle') {
      const lang = asset.lang || 'ru';
      if (!edition.subtitles.has(lang)) edition.subtitles.set(lang,asset);
    }
    else {
      const voiceKey=(asset.lang || 'ru')+':'+asset.studio.toLowerCase();
      const previous=edition.voices.get(voiceKey);
      if (!previous) edition.voices.set(voiceKey,{...asset,alternates:[]});
      else if (previous.url.href!==asset.url.href && previous.alternates.length<2 &&
          !previous.alternates.some(item=>item.url.href===asset.url.href)) previous.alternates.push(asset);
    }
  }
  for (const edition of editions.values()) {
    if (!edition.video || !edition.video.edition) continue;
    for (const asset of supplemental.get(edition.animeId+':'+edition.episode) || []) {
      const key=(asset.lang || 'ru')+':'+(asset.studio || '').toLowerCase();
      // Untagged torrent audio can be verified against the reference duration and sound.
      if (asset.kind==='audio' && !edition.voices.has(key)) edition.voices.set(key,asset);
    }
  }
  return [...editions.values()].filter(edition=>edition.video && (includeOriginal || edition.voices.size>=2))
    .sort((a,b)=>a.animeId-b.animeId || a.episode-b.episode || b.voices.size-a.voices.size);
}

async function download(asset, path, budget) {
  const result = await response(asset.url,20*60*1000);
  let allowance=asset.kind==='subtitle' ? Math.min(budget.remaining,2_000_000) : budget.remaining;
  if (Number(result.headers.get('content-length')) > allowance) {
    await result.body.cancel();
    throw new DubSourceMismatch('Dub source exceeds the remaining download budget');
  }
  const meter = new Transform({transform(chunk, _encoding, next) {
    allowance -= chunk.byteLength;
    budget.remaining -= chunk.byteLength;
    next(allowance < 0 ? new DubSourceMismatch('Dub sources exceed the episode download budget') : null,chunk);
  }});
  await pipeline(Readable.fromWeb(result.body),meter,createWriteStream(path,{flags:'wx'}));
}

export function existingDubStatus(episode, expectedVoices) {
  const normalize=label=>String(label??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
  const wanted=new Set(expectedVoices.filter(voice=>voice.lang==='uk').map(voice=>normalize(voice.studio)).filter(Boolean));
  if (!wanted.size) return 'waiting';
  const all=episode?.episode_voices??[];
  const matching=all.filter(voice=>voice.lang==='uk' && wanted.has(normalize(voice.studio_name)));
  const hasStream=value=>{
    try {
      const url=new URL(value);
      return url.protocol==='https:'&&!url.username&&!url.password&&/\.(?:m3u8|mp4)$/i.test(url.pathname);
    } catch { return false; }
  };
  if (matching.some(voice=>hasStream(voice.stream_url || episode.master_m3u8_url))) return 'existing';
  // An incomplete unique slot needs reconciliation; never upload another
  // package into an already-occupied record or replace a protected master.
  if (matching.length || episode?.source_type==='self_hosted') return 'waiting';
  return 'missing';
}

async function publishEdition(supabase, edition, env) {
  const {data:episode,error} = await supabase.from('anime_episodes')
    .select('source_type,master_m3u8_url,op_start,op_end,episode_voices(studio_name,lang,stream_url),episode_subtitles(label,lang)')
    .eq('anime_id',edition.animeId).eq('episode_number',edition.episode).maybeSingle();
  if (error) throw new Error('Could not read the existing episode', {cause:error});
  const status=existingDubStatus(episode,[...edition.voices.values()]);
  if (status!=='missing') return status;
  const folder = await mkdtemp(join(tmpdir(),'komi-auto-dub-'));
  try {
    const budget = {remaining:editionDownloadLimitBytes};
    const downloads = new Map();
    async function fetchMedia(asset,name) {
      const cached = downloads.get(asset.url.href);
      if (cached) return await cached;
      const path = join(folder,name);
      const loaded = asset.torrent ? downloadTorrent(asset,path,budget) : download(asset,path,budget).then(()=>path);
      downloads.set(asset.url.href,loaded);
      return await loaded;
    }
    const originalPath = await fetchMedia(edition.video,'video');
    const info = await inspectDubMedia(originalPath);
    const track = info.streams.find(stream=>stream.codec_type==='video');
    const videoDuration = mediaDuration(track,info);
    if (!Number.isFinite(videoDuration) || !track ||
        (edition.video.torrent && !(track.height>=1080 || (track.width>=1920 && track.height>=720))))
      throw new DubSourceMismatch('Indexed video is not a valid 1080p source');
    const voices = [];
    const usedTracks = new Set();
    const jp = japaneseAudio(info);
    if (edition.video.requiresOriginal && jp===null)
      throw new DubSourceMismatch('The Ukrainian video release has no verified Japanese reference track');
    const reference = {path:originalPath,index:jp,duration:videoDuration};
    const embedded = [{path:originalPath,info,offsetMs:0}];
    for (const entry of edition.voices.values()) for (const voice of [entry,...(entry.alternates || [])]) {
      try {
        const path = await fetchMedia(voice,'audio-'+downloads.size);
        const voiceInfo = await inspectDubMedia(path);
        const embeddedVideo=voiceInfo.streams.find(stream=>stream.codec_type==='video');
        if (embeddedVideo && Math.abs(mediaDuration(embeddedVideo,voiceInfo)-videoDuration)<=.35 &&
            !embedded.some(source=>source.path===path)) embedded.push({path,info:voiceInfo,offsetMs:0});
        const audioIndex = matchingDubAudio(voiceInfo,voice,videoDuration);
        const key = path + ':' + audioIndex;
        if (audioIndex===null || usedTracks.has(key)) throw new DubSourceMismatch('Studio or duration could not be verified');
        const track = voiceInfo.streams.filter(item=>item.codec_type==='audio')[audioIndex];
        const offsetMs=await alignDubAudio(reference,{path,index:audioIndex,duration:mediaDuration(track,voiceInfo),offsetMs:voice.offsetMs});
        if (offsetMs===null) throw new DubSourceMismatch('The release offset could not be established within 25 seconds');
        usedTracks.add(key);
        voices.push({studio:voice.studio,path,offsetMs,audioIndex,lang:voice.lang || 'ru'});
        const embeddedSource=embedded.find(source=>source.path===path);
        if (embeddedSource) embeddedSource.offsetMs=offsetMs;
        else if (embeddedVideo) embedded.push({path,info:voiceInfo,offsetMs});
        break;
      } catch (error) {
        if (!(error instanceof DubSourceMismatch || error instanceof DubSourceTemporaryError)) throw error;
        console.warn(`Dub candidate ${edition.animeId}/${edition.episode}, ${voice.studio}: ${error.message}`);
      }
    }
    if (jp!==null) voices.push({studio:originalStudio,path:originalPath,lang:'ja',audioIndex:jp});
    if (!voices.some(v=>v.lang==='uk')) return 'waiting';
    const subtitles = [];
    for (const lang of ['uk','ru']) {
      const label=lang==='uk'?'Українські':'Русские';
      const sources=embedded.map(source=>({...source,track:languageSubtitle(source.info,lang)})).filter(source=>source.track);
      const indexed=edition.subtitles.get(lang);
      if (indexed) sources.push({indexed});
      for (const [index,source] of sources.entries()) {
        try {
          const path=join(folder,`subtitle-${lang}-${index}.ass`);
          let valid;
          if (source.indexed) {
            const input=await fetchMedia(source.indexed,`sub-${lang}-${index}`);
            const info=await inspectDubMedia(input);
            valid=await extractRussianAss(input,info.streams.find(track=>track.codec_type==='subtitle'),path);
          } else valid=await extractRussianAss(source.path,source.track,path,source.offsetMs);
          if (valid) {
            subtitles.push({label,path,lang});
            break;
          }
        } catch (error) {
          if (!(error instanceof DubSourceMismatch || error instanceof DubSourceTemporaryError)) throw error;
          console.warn(`Subtitle candidate ${edition.animeId}/${edition.episode} ${lang}: ${error.message}`);
        }
      }
    }
    const payload = {anime_id:edition.animeId,shikimori_id:edition.animeId,episode_number:edition.episode,source_type:'self_hosted'};
    if (episode?.op_start != null && episode?.op_end != null) {
      payload.op_start = episode.op_start;
      payload.op_end = episode.op_end;
    }
    const published = await publishEpisode({episode:payload,videoPath:originalPath,voices,subtitles},env,{
      protectSelfHosted:true,rotateStorage:false,
    }).catch(error => {
      if (!(error instanceof HlsVideoInputError)) throw error;
      const Failure = error.retryable ? DubSourceTemporaryError : DubSourceMismatch;
      throw new Failure(error.message,{cause:error});
    });
    if (published.skipped) return 'waiting';
    console.log(`Published ${edition.animeId}/${edition.episode}: ${voices.map(voice=>voice.lang).join(', ')}, ${subtitles.length} ASS track(s).`);
    return 'published';
  } finally {
    await rm(folder,{recursive:true,force:true});
  }
}

export function parseDubWorkerArgs(args) {
  const {values} = parseArgs({args,options:{
    'retry-unavailable':{type:'boolean'},'no-rotation':{type:'boolean'},'shikimori-id':{type:'string'},'max-episodes':{type:'string'},
  }});
  const target = values['shikimori-id'] ? positiveInteger(values['shikimori-id']) : null;
  const maxEpisodes = values['max-episodes'] ? positiveInteger(values['max-episodes']) : 3;
  if ((values['shikimori-id']!==undefined && !target) || !maxEpisodes || maxEpisodes>3)
    throw new Error('Pass a positive --shikimori-id and --max-episodes between 1 and 3.');
  return {values,target,maxEpisodes,rotateStorage:!values['no-rotation']};
}

export async function run(args=process.argv.slice(2)) {
  const {values,target,maxEpisodes,rotateStorage} = parseDubWorkerArgs(args);
  await readWorkerEnv();
  const env = {...process.env,MEDIA_S3_BUCKET:process.env.MEDIA_S3_BUCKET?.trim() || 'komi-self-hosted',MEDIA_UPLOAD_TRANSPORT:'s3'};
  if(!r2Storage(env)){
    console.info('Dub uploads paused until Cloudflare R2 is configured.');
    return;
  }
  if(!env.MEDIA_CDN_PUBLIC_URL?.startsWith('https://') || /\.supabase\.co$/i.test(new URL(env.MEDIA_CDN_PUBLIC_URL).hostname))
    throw Error('Configure a public R2 media CDN before enabling uploads');
  delete env.MEDIA_S3_SESSION_TOKEN;
  const mirrors=env.MEDIA_UK_NYAA_MIRRORS ?? 'https://nyaa.wiki';
  const feeds = feedSettings(env.MEDIA_DUB_FEEDS);
  if (env.MEDIA_S3_BUCKET !== 'komi-self-hosted') throw new Error('Auto dubs require the komi-self-hosted bucket');
  for (const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','MEDIA_S3_ENDPOINT','MEDIA_S3_ACCESS_KEY','MEDIA_S3_SECRET_KEY','MEDIA_CDN_PUBLIC_URL']) {
    if (!env[key]?.trim()) throw new Error(`Set ${key} for auto dubs`);
  }
  await checkMediaStorage(env);
  console.log('S3 storage preflight passed for komi-self-hosted.');
  const assets = (await Promise.all(feeds.map(readIndex))).flat();
  const supabase = createClient(env.SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  });
  if (values['retry-unavailable']) {
    const requeue = supabase.from('stream_priority_queue')
      .update({status:'pending',retry_at:null,updated_at:new Date().toISOString()});
    const {data,error} = await (target
      ? requeue.eq('shikimori_id',target).in('status',['unavailable','pending'])
      : requeue.eq('status','unavailable')).select('shikimori_id');
    if (error) throw new Error('Could not requeue unavailable dub requests',{cause:error});
    console.log(`Requeued ${data.length} dub request(s).`);
  }
  const deadline = Date.now()+55*60000;
  let claimed = 0;
  for (let index=0; index<(target ? 1 : 5); index++) {
    const now = new Date().toISOString();
    const {data,error} = target ? await supabase.from('stream_priority_queue')
      .update({status:'processing',updated_at:now,retry_at:null}).eq('shikimori_id',target)
      .eq('status','pending').or('retry_at.is.null,retry_at.lte.'+now).select()
      : await supabase.rpc('claim_stream_request');
    if (error) throw new Error('Could not claim a dub request',{cause:error});
    const request = data?.[0];
    if (!request) break;
    claimed++;
    const {data:links,error:linkError} = await supabase.from('stream_season_links')
      .select('stream_anime_id,season_number').eq('anime_id',request.shikimori_id);
    if (linkError) throw new Error('Could not read season links',{cause:linkError});
    const ids = new Set([Number(request.shikimori_id), ...links.map(link => Number(link.stream_anime_id))]);
    let published = 0;
    let more = false;
    let suitable = false;
    let deferred = false;
    let capacityError = null;
    let rawFound = false;
    const waiting = new Set();
    try {
      const {data:cards,error:catalogError} = await supabase.from('anime_catalog')
        .select('shikimori_id,data').in('shikimori_id',[...ids]);
      if (catalogError) throw new Error('Could not read title metadata',{cause:catalogError});
      const seasons = new Map(links.map(link=>[Number(link.stream_anime_id),link.season_number]));
      const catalogCards = cards.flatMap(({shikimori_id,data:card})=>{
        const id=Number(shikimori_id);
        return card?.title ? [{...card,id,seasonNumber:seasons.get(id) || 1}] : [];
      });
      for (const card of catalogCards) {
        const hasVideo=()=>assets.some(asset=>asset.animeId===card.id && asset.kind==='video');
        const discover=async get=>{
          try { assets.push(...await get()); }
          catch (error) {
            if (!(error instanceof DubSourceTemporaryError)) throw error;
            console.warn(`Video index ${card.id}: ${error.message}`);
            deferred=true;
          }
        };
        if (!hasVideo()) await discover(()=>findRecentIndexedDubs(card,{videoOnly:true}));
        if (!hasVideo()) await discover(()=>findIndexedDubs(card,{videoOnly:true}));
        for (const origin of mirrors.split(',').map(value=>value.trim()).filter(Boolean)) {
          if (hasVideo()) break;
          await discover(()=>findIndexedDubs(card,{videoOnly:true,origin}));
        }
        let rutor = [];
        try {
          const ukrainian=await findUkrainianDubs(card,mirrors);
          assets.push(...ukrainian);
          for (const asset of ukrainian) {
            if (asset.kind==='audio' && asset.fullVideo && !assets.some(candidate=>candidate.animeId===card.id &&
              candidate.episode===asset.episode && candidate.kind==='video' && candidate.edition===asset.edition))
              assets.push({...asset,kind:'video',requiresOriginal:true});
          }
        } catch (error) {
          if (!(error instanceof DubSourceTemporaryError)) throw error;
          console.warn(`Ukrainian release search ${card.id}: ${error.message}`);
          deferred = true;
        }
        try {
          rutor = await findRutorDubs(card);
          assets.push(...rutor);
        } catch (error) {
          if (!(error instanceof DubSourceTemporaryError)) throw error;
          console.warn(`RuTor search ${card.id}: ${error.message}`);
          deferred = true;
        }
        const found = assets.filter(asset=>asset.animeId===card.id);
        const videos = new Set(found.filter(asset=>asset.kind==='video').map(asset=>asset.url.href));
        const voices = new Set(rutor.map(asset=>asset.url.searchParams.get('xt')));
        const uk = new Set(found.filter(asset=>asset.lang==='uk').map(asset=>asset.url.href));
        console.log(`Indexed search ${card.id}: ${videos.size} video releases, ${voices.size} RuTor studio releases, ${uk.size} Ukrainian releases.`);
      }
      const editions = availableEpisodes(assets,ids,{includeOriginal:true});
      rawFound = editions.length>0;
      const attempted = new Set();
      const done = new Set();
      for (const edition of editions) {
        const key = edition.animeId + ':' + edition.episode;
        if (done.has(key)) continue;
        if (published>=maxEpisodes ||
            (values['max-episodes'] && !attempted.has(key) && attempted.size>=maxEpisodes) ||
            Date.now()>deadline) {
          more = true;
          break;
        }
        try {
          const result = await publishEdition(supabase,edition,env);
          if (result!=='existing') attempted.add(key);
          if (result==='published') published++;
          if (result!=='waiting') {
            suitable = true;
            done.add(key);
            waiting.delete(key);
          } else {
            waiting.add(key);
            console.log(`Dub candidate ${edition.animeId}/${edition.episode}: no verified dub or subtitles.`);
          }
        } catch (error) {
          attempted.add(key);
          waiting.add(key);
          if (!rotateStorage && error instanceof MediaStorageCapacityError) {
            capacityError = error;
            deferred = true;
            break;
          }
          if (error instanceof DubSourceTemporaryError) {
            deferred = true;
            console.warn(`Dub candidate ${edition.animeId}/${edition.episode} deferred: ${error.message}`);
            continue;
          }
          if (!(error instanceof DubSourceMismatch)) throw error;
          console.warn(`Dub candidate ${edition.animeId}/${edition.episode}: ${error.message}`);
        }
      }
    } catch (error) {
      if (!(error instanceof DubSourceTemporaryError)) throw error;
      console.warn(`Dub request ${request.shikimori_id} deferred: ${error.message}`);
      deferred = true;
    }
    const awaitingMedia = rawFound && (!suitable || waiting.size>0);
    const status = more || deferred || awaitingMedia ? 'pending' : suitable ? 'completed' : 'unavailable';
    const retryAt = deferred ? new Date(Date.now()+2*3600000).toISOString()
      : (status === 'unavailable' || awaitingMedia) ? new Date(Date.now()+7*86400000).toISOString() : null;
    const {error:updateError} = await supabase.from('stream_priority_queue')
      .update({status,retry_at:retryAt,updated_at:new Date().toISOString()}).eq('shikimori_id',request.shikimori_id)
      .eq('status','processing').eq('updated_at',request.updated_at);
    if (updateError) throw new Error('Could not update dub request status',{cause:updateError});
    console.log(`Dub request ${request.shikimori_id}: ${status}, published ${published} episodes`);
    if (capacityError) throw capacityError;
    if (more || Date.now()>deadline) break;
  }
  if (!claimed) console.log('No dub requests are due.');
}
