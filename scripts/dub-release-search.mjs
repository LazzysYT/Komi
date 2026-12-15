import {XMLParser} from 'fast-xml-parser';
import {execFile} from 'node:child_process';
import {lstat,mkdir,realpath,readdir,writeFile} from 'node:fs/promises';
import {join,relative,sep} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {promisify} from 'node:util';
import {studioLanguage,streamLanguage,ukrainianStudios} from './stream-track-language.mjs';

const exec = promisify(execFile);
const parser = new XMLParser({ignoreAttributes:false,removeNSPrefix:true,processEntities:false,parseTagValue:false});
const indexOrigin = 'https://nyaa.si';
const videoGroups = ['SubsPlease','Erai-raws','Judas'];
const studios = [
  ['Студийная Банда',['StudioBand','Студийная Банда']],
  ['Dream Cast',['Dream Cast','DreamCast']],
  ['SHIZA Project',['SHIZA Project','SHIZA']],
  ['AniDUB',['AniDUB']],
];
const maxTorrent = 2_000_000;
const maxRss = 2_000_000;
const mediaExtension = /\.(?:mkv|mp4|m4a|aac|flac|ass|vtt)$/i;
const extraTrack = /\b(?:ncop|nced|op\d{0,2}|ed\d{0,2}|trailer|preview|sample|bonus|extras?|ova|oad|specials?)\b/iu;
const recentRss = new Map();
const featuredUkrainianTitles = {
  16498:'Атака титанів',38000:'Клинок, який знищує демонів',40748:'Магічна битва',
  44511:'Людина-бензопила',52991:'Фрірен: продовження подорожі',
};

export class DubSourceTemporaryError extends Error {}
export class DubSourceMismatch extends Error {}

export function normalName(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/ё/g,'е')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

export async function readSource(url,limit) {
  for (let attempt=0;attempt<3;attempt++) {
    let response;
    try {
      response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000)});
      if (!response.ok) {
        await response.body?.cancel();
        throw new DubSourceTemporaryError(`Источник ${url.hostname} вернул HTTP ${response.status}`);
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > limit) throw new DubSourceMismatch('Source metadata exceeds the allowed size');
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    } catch (error) {
      if (error instanceof DubSourceMismatch) throw error;
      const status = response?.status;
      if (attempt === 2 || (status && status < 500 && status !== 429))
        throw new DubSourceTemporaryError(error instanceof DubSourceTemporaryError ? error.message : `Источник ${url.hostname} недоступен`);
      await sleep(Math.min(10000,Math.max(600*2**attempt,Number(response?.headers.get('Retry-After'))*1000 || 0)));
    }
  }
}

export function cardAliases(card) {
  return [...new Map([card.romaji,card.originalTitle,card.englishTitle,card.title,card.ukrainianTitle,featuredUkrainianTitles[card.id]]
    .filter(value=>typeof value==='string' && value.trim())
    .map(value=>[normalName(value),value.trim()])).values()];
}

export function knownEpisodes(card) {
  const entries = Array.isArray(card.episodes) ? card.episodes : [];
  const hasMultipleSeasons = new Set(entries.map(item=>Number(item?.season) || 1)).size>1;
  const episodes = entries.filter(item=>!item?.supplemental &&
    (!hasMultipleSeasons || (Number(item?.season) || 1)===(card.seasonNumber || 1)))
    .map(item=>Number(item?.number ?? item?.title?.match(/^(?:серия|эпизод)\s+(\d+)/iu)?.[1]));
  const declared = Number(card.episodeCount ?? card.episodesTotal ?? card.episodes);
  if (Number.isSafeInteger(declared) && declared>0 && declared<=1500 && !hasMultipleSeasons) {
    for (let number=1;number<=declared;number++) episodes.push(number);
  }
  return [...new Set(episodes.filter(number=>Number.isSafeInteger(number) && number>0 && number<=1500))];
}

export function movieCard(card) {
  return /^(?:movie|film|фильм|полнометражный фильм)$/iu.test(card.type || '')
    || Number(card.episodeCount ?? card.episodesTotal ?? (typeof card.episodes==='number' ? card.episodes : null))===1;
}

function cleanTitle(raw,year) {
  const releaseYear = raw.match(/[([]((?:19|20)\d{2})[)\]]/)?.[1];
  if (releaseYear && year && Number(releaseYear)!==year) return [];
  return raw.replace(/\[[^\]]*\]/g,'').replace(/\([^)]*\)/g,'')
    .replace(/\s+[-–—]\s*$/,'').split(/\s+[\/|]\s+/).map(normalName).filter(Boolean);
}

function releaseEpisodes(raw,card,isVideo) {
  const title = raw.replace(mediaExtension,'').replace(/^(?:\s*\[[^\]]+\])+\s*/,'').trim();
  if (/\b(?:hardsub|hard\s+sub)\b/iu.test(raw) || (isVideo && /\bav1\b/iu.test(raw))) return [];
  const aliases = new Set(cardAliases(card).map(normalName));
  const movie = movieCard(card);
  const matches = prefix=>cleanTitle(prefix,Number(card.year)).some(name=>aliases.has(name));
  const releaseYear = title.match(/[([]((?:19|20)\d{2})[)\]]/)?.[1];
  if (releaseYear && Number(card.year) && Number(releaseYear)!==Number(card.year)) return [];
  const base = title.replace(/(?:\s+(?:\[[^\]]*\]|\([^)]*\)|1080p|bd[ .-]?rip|blu[ .-]?ray|web[ .-]?(?:dl|rip)))+\s*$/iu,'');
  const range = /^(.*?)\s+(?:[-–—]\s+)?[[(]?(\d{1,4})\s*[-–—~]\s*(\d{1,4})(?:[\])])?(?=\s*(?:[[(]|$))/iu.exec(title);
  if (range && matches(range[1]) && !movie) {
    const start=Number(range[2]),end=Number(range[3]);
    if (start<1 || end<=start || end>1500) return [];
    const declared = knownEpisodes(card);
    const numbers = declared.length ? declared.filter(number=>number>=start && number<=end)
      : Array.from({length:end-start+1},(_,offset)=>start+offset);
    return numbers.map(episode=>({episode,batch:true}));
  }
  const single = /^(.*?)\s+[-–—]\s+(\d{1,4})(?:v\d+)?(?=\s*(?:[[(]|$))/iu.exec(title)
    || /^(.*?)\s+[[(](?:(?:эпизод|серия|episode)\s*)?(\d{1,3})(?=\s*(?:[\])]|из\s))/iu.exec(title);
  if (single && matches(single[1]) && Number(single[2])>0 && (!movie || Number(single[2])===1)) {
    return movie ? [{episode:1,movie:true}] : [{episode:Number(single[2])}];
  }
  if (movie && matches(base) && !extraTrack.test(base)) return [{episode:1,movie:true}];
  const season = /^(.*?)\s+(?:[-–—]\s+)?(?:season\s+(\d+)|s(\d{1,2})|сезон\s+(\d+))\s*(?:[-–—]\s+)?$/iu.exec(base);
  const seasonNumber = Number(season?.[2] || season?.[3] || season?.[4]);
  const eligibleSeason = season && (matches(base) || (seasonNumber===(card.seasonNumber || 1) && matches(season[1])));
  const batchPrefix = base.replace(/\s+(?:[-–—]\s+)?(?:batch|complete|pack|комплект|полный сезон|bd[ .-]?rip)$/iu,'');
  if (!movie && (eligibleSeason || (matches(batchPrefix) && (batchPrefix!==base ||
      /\b(?:batch|complete|pack)\b|комплект/iu.test(raw) || releaseEdition(raw)==='blu-ray')))) {
    return knownEpisodes(card).map(episode=>({episode,batch:true,seasonNumber:seasonNumber || card.seasonNumber || 1}));
  }
  return [];
}

export function releaseEdition(raw) {
  if (/\b(?:blu[ .-]?ray|bd[ .-]?rip|bdrip|bdremux|bd)\b/i.test(raw)) return 'blu-ray';
  if (/\b(?:web[ .-]?dl|web[ .-]?rip)\b/i.test(raw)) return 'web';
  return null;
}

export function nyaaAssets(xml, card, search) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new DubSourceMismatch('Invalid RSS markup declarations');
  const channel = parser.parse(xml)?.rss?.channel;
  if (!channel) throw new DubSourceTemporaryError('Индекс nyaa.si не вернул RSS');
  const items = Array.isArray(channel.item) ? channel.item : channel.item ? [channel.item] : [];
  const seasonNumber = card.seasonNumber>1 ? card.seasonNumber : cardAliases(card).reduce((season,name)=>{
    const suffix = name.match(/(?:season\s+(\d+)|(\d+)(?:st|nd|rd|th)\s+season|сезон\s+(\d+))$/iu);
    return season || Number(suffix?.slice(1).find(Boolean));
  },0) || 1;
  return items.flatMap(item => {
    const raw = String(item.title || '');
    const origin = search.origin ?? indexOrigin;
    const url = URL.parse(String(item.enclosure?.['@_url'] || item.link || ''),origin);
    if (!url || ![origin,indexOrigin].includes(url.origin) || !/^\/download\/\d+\.torrent$/.test(url.pathname) || url.search ||
        !Number.isFinite(Number(item.seeders)) || Number(item.seeders) < 1) return [];
    const isVideo = search.kind === 'video';
    const group = raw.match(/^\[([^\]]+)\]/)?.[1];
    if (isVideo && (!videoGroups.some(label=>normalName(label)===normalName(group)) || !/\b1080p\b/i.test(raw))) return [];
    let titleTokens = ' ' + normalName(raw) + ' ';
    // A studio name may also be a word in the title (e.g. Tsubaki).
    if(search.lang==='uk') for(const name of cardAliases(card).map(normalName).sort((a,b)=>b.length-a.length)){
      if(name) titleTokens=titleTokens.replace(' '+name+' ',' ');
    }
    const hasLabel = label=>titleTokens.includes(' '+normalName(label)+' ');
    const named = search.lang==='uk' ? ukrainianStudios.filter(([,labels])=>labels.some(hasLabel)) : [];
    if (!isVideo && !search.labels.some(hasLabel) && !named.length) return [];
    const subtitles = search.lang==='uk' && /\b(?:subtitles?|subbed|ass|vtt)\b|субтитр/iu.test(raw);
    const voices = named.length ? named : [[search.studio || 'Українська озвучка',search.labels]];
    const cut = releaseEdition(raw) || (isVideo ? 'web' : null);
    return releaseEpisodes(raw,{...card,seasonNumber},isVideo).flatMap(episode=>{
      const common={animeId:card.id,url,lang:search.lang,offsetMs:0,edition:cut,fullVideo:/\b1080p\b/.test(titleTokens),
        torrent:true,seeders:Number(item.seeders),seasonNumber,...episode};
      if (isVideo) return [{...common,kind:'video'}];
      if (subtitles && /(?:\.ass|\.vtt|\bsubtitles?\s+only|лише субтитри)/iu.test(raw)) return [{...common,kind:'subtitle'}];
      return voices.map(([studio,studioAliases])=>({...common,kind:'audio',studio,studioAliases,requireStudioLabel:named.length>1}));
    });
  }).sort((a,b)=>b.seeders-a.seeders);
}

const videoSearch = {kind:'video'};
const audioSearches = studios.map(([studio,labels])=>({kind:'audio',studio,labels}));

function indexUrl(kind, query, origin = indexOrigin) {
  const url = new URL(origin);
  url.search = new URLSearchParams({page:'rss',c:kind==='video'?'1_2':'1_0',f:'0',...(query ? {q:query} : {})});
  return url;
}

const ukrainianSearch = {kind:'audio',lang:'uk',labels:['Ukrainian','UKR','UA','Українська','Українською']};

export async function findUkrainianDubs(card, mirrors = '') {
  const origins = [indexOrigin,...mirrors.split(',').map(value=>value.trim()).filter(Boolean)];
  const names = cardAliases(card).slice(0,3);
  const assets = new Map();
  let available = false;
  let failure;
  for (const origin of new Set(origins)) {
    if (URL.parse(origin)?.origin!==origin || !origin.startsWith('https://')) throw new Error('MEDIA_UK_NYAA_MIRRORS requires HTTPS origins');
    try {
      for (const name of names) for (const term of ['Ukrainian','UKR','UA']) {
        const url = indexUrl('audio',name+' '+term,origin);
        url.searchParams.set('c','1_3');
        const candidates = nyaaAssets((await readSource(url,maxRss)).toString('utf8'),card,{...ukrainianSearch,origin});
        available = true;
        for (const asset of candidates) assets.set([asset.episode,asset.kind,asset.studio,asset.url.href].join('|'),asset);
        await sleep(450);
      }
    } catch (error) {
      if (!(error instanceof DubSourceTemporaryError)) throw error;
      failure = error;
    }
    if (assets.size) break;
  }
  if (!available && failure) throw failure;
  return [...assets.values()];
}

export function indexedQueries(card,{videoOnly=false}={}) {
  const aliases = cardAliases(card);
  return [videoSearch,...(videoOnly ? [] : audioSearches)].flatMap(search=>{
    const terms = search.kind==='video' ? ['1080p'] : search.labels;
    return aliases.flatMap(title=>terms.map(term=>({search,url:indexUrl(search.kind,`${title} ${term}`)})));
  });
}

export async function findRecentIndexedDubs(card,{videoOnly=false}={}) {
  const assets = [];
  for (const search of [videoSearch,...(videoOnly ? [] : audioSearches)]) {
    if (!recentRss.has(search.kind)) {
      recentRss.set(search.kind,(await readSource(indexUrl(search.kind),maxRss)).toString('utf8'));
      await sleep(450);
    }
    assets.push(...nyaaAssets(recentRss.get(search.kind),card,search));
  }
  return assets;
}

export async function findIndexedDubs(card,options) {
  const assets = new Map();
  for (const {search,url} of indexedQueries(card,options)) {
    if (options?.origin) {
      const replacement=new URL(options.origin);
      if (replacement.protocol!=='https:' || replacement.origin!==options.origin) throw new Error('Invalid media index origin');
      url.host=replacement.host;
    }
    for (const asset of nyaaAssets((await readSource(url,maxRss)).toString('utf8'),card,{...search,origin:url.origin})) {
      assets.set([asset.kind,asset.studio,asset.episode,asset.url.href].join('|'),asset);
    }
    await sleep(450);
  }
  return [...assets.values()];
}

function safeTorrentPath(path) {
  return path.split('/').every(part=>part && part!=='.' && part!=='..' &&
    !/[<>:"\\|?*\u0000-\u001f]|[ .]$|^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/iu.test(part));
}

function filenameEpisode(path,seasonNumber,requireSeason=false) {
  const parts = path.split('/');
  const file = parts.pop();
  const directorySeason = parts.map(part=>part.match(/(?:^|[ ._-])(?:(?:season|сезон)[ ._-]+|s)(\d{1,2})(?=$|[ ._-])/iu)?.[1])
    .find(Boolean);
  if (directorySeason && Number(directorySeason)!==seasonNumber) return null;
  const name = file.replace(mediaExtension,'')
    .replace(/^(?:\s*\[[^\]]+\])+\s*/,'').trim();
  if (extraTrack.test(name)) return null;
  const season = /(?:^|[ ._-])s(\d{1,2})[ ._-]*e(\d{1,4})(?!\d)/iu.exec(name);
  if (season) return Number(season[1])===seasonNumber ? Number(season[2]) : null;
  const seasonByEpisode = /(?:^|[ ._[(\-])(\d{1,2})x(\d{1,4})(?!\d)/iu.exec(name);
  if (seasonByEpisode) return Number(seasonByEpisode[1])===seasonNumber ? Number(seasonByEpisode[2]) : null;
  if (requireSeason && !directorySeason) return null;
  const episode = /(?:^|\s)(?:episode|ep\.?|e|серия|эпизод)\s*(\d{1,4})(?!\d)/iu.exec(name)
    || /\s+-\s*(\d{1,4})(?:v\d+)?(?=\s*(?:[[(]|$))/iu.exec(name)
    || /\s+\[(\d{1,3})\](?=\s*(?:[[(]|$))/iu.exec(name)
    || /^(\d{1,4})(?:v\d+)?(?=\s*(?:[[(]|$|[-_. ]\s*[^\d]))/iu.exec(name)
    || /[._ -](\d{1,3})(?:v\d+)?$/iu.exec(name);
  return Number(episode?.[1]) || null;
}

export function torrentFile(listing,budget,asset={}) {
  const files = [...listing.matchAll(/^\s*(\d+)\|([^\r\n]+)\r?\n\s*\|([^\r\n]+)$/gm)];
  const listedRows = listing.match(/^\s*\d+\|/gm)?.length || 0;
  if (listedRows!==files.length || files.some(([,,path])=>!safeTorrentPath(path.trim().replace(/^\.[/\\]/,'').replace(/\\/g,'/'))))
    throw new DubSourceMismatch('Unsafe torrent file listing');
  const media = files.map(([,index,rawPath,size])=>{
    const path = rawPath.trim().replace(/^\.[/\\]/,'').replace(/\\/g,'/');
    const digits = size.trim().match(/\(([\d,]+)(?:\s+B)?\)\s*$/)?.[1] || size.trim().match(/^([\d,]+)\s*B?$/)?.[1];
    return {index:Number(index),path,bytes:Number(digits?.replace(/,/g,''))};
  }).filter(file=>mediaExtension.test(file.path) &&
    (asset.kind==='subtitle' ? /\.(?:ass|vtt)$/i.test(file.path) : !/\.(?:ass|vtt)$/i.test(file.path)));
  let matches = [];
  if (asset.batch) {
    matches = media.filter(file=>filenameEpisode(file.path,asset.seasonNumber || 1,asset.multiSeason)===asset.episode);
  } else if (asset.movie) {
    matches = media.filter(file=>!extraTrack.test(file.path.split('/').at(-1)));
  } else if (files.length===1 || asset.rutor) {
    matches = media;
  }
  if (matches.length!==1) throw new DubSourceMismatch('Torrent must contain one media file matching the requested episode or film');
  const [file] = matches;
  const allowance=asset.kind==='subtitle' ? Math.min(budget.remaining,2_000_000) : budget.remaining;
  if (!Number.isSafeInteger(file.bytes) || file.bytes<1 || file.bytes>allowance)
    throw new DubSourceMismatch('Selected torrent file exceeds the remaining download budget');
  return file;
}

export async function downloadTorrent(asset,directory,budget) {
  const executable = process.env.ARIA2C_PATH || 'aria2c';
  const content = join(directory,'content');
  await mkdir(content,{recursive:true});
  const options = {windowsHide:true,timeout:15000,maxBuffer:512*1024,env:{...process.env,LC_ALL:'C'}};
  const clean = ['--no-conf=true','--console-log-level=error','--summary-interval=0'];
  let manifest = join(directory,'source.torrent');
  if (asset.magnet) {
    const metadataDirectory = join(directory,'metadata');
    await mkdir(metadataDirectory);
    try {
      await exec(executable,[...clean,'--bt-metadata-only=true','--bt-save-metadata=true','--seed-time=0',
        '--bt-enable-lpd=false','--enable-dht6=false','--no-netrc=true','--dir='+metadataDirectory,
        '--dht-file-path='+join(metadataDirectory,'dht.dat'),asset.url.href],{...options,timeout:90_000});
    } catch (error) {
      if (error.code==='ENOENT') throw new Error('aria2c is required to resolve magnet metadata');
      throw new DubSourceTemporaryError('Magnet metadata is unavailable from peers');
    }
    const files = (await readdir(metadataDirectory)).filter(name=>/^[\da-f]{40}\.torrent$/i.test(name));
    if (files.length!==1) throw new DubSourceMismatch('Magnet did not yield a unique torrent manifest');
    manifest = join(metadataDirectory,files[0]);
    if ((await lstat(manifest)).size>maxTorrent) throw new DubSourceMismatch('Magnet manifest exceeds the allowed size');
  } else {
    await writeFile(manifest,await readSource(asset.url,maxTorrent),{flag:'wx'});
  }
  let listing;
  try {
    ({stdout:listing} = await exec(executable,[...clean,'--show-files=true',manifest],options));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('aria2c is required to download indexed releases');
    throw new DubSourceMismatch('Invalid torrent file listing');
  }
  const {index,path,bytes} = torrentFile(listing,budget,asset);
  try {
    await exec(executable,[...clean,'--seed-time=0',`--enable-dht=${Boolean(asset.rutor || /^nyaa\.(?:si|wiki)$/.test(asset.url.hostname))}`,'--enable-dht6=false',
      '--bt-enable-lpd=false','--enable-peer-exchange=false','--allow-overwrite=false',
      '--no-netrc=true','--dht-file-path='+join(directory,'dht.dat'),
      '--auto-file-renaming=false','--file-allocation=none','--max-tries=2','--timeout=35',
      '--connect-timeout=15','--lowest-speed-limit=32K','--bt-stop-timeout=120',
      `--select-file=${index}`,'--bt-remove-unselected-file=true','--dir='+content,manifest],{...options,timeout:8*60*1000});
  } catch {
    throw new DubSourceTemporaryError('Torrent transfer did not finish within the download window');
  }
  const fullPath = join(content,path);
  const info = await lstat(fullPath);
  const location = relative(await realpath(content),await realpath(fullPath));
  if (!info.isFile() || location!==path.split('/').join(sep) || info.size!==bytes)
    throw new DubSourceMismatch('Torrent file does not match its manifest');
  budget.remaining -= info.size;
  return fullPath;
}

export async function inspectDubMedia(path) {
  try {
    const {stdout} = await exec(process.env.FFPROBE_PATH || 'ffprobe',[
      '-v','error','-protocol_whitelist','file,crypto,data','-show_format','-show_streams','-of','json',path,
    ],{windowsHide:true,timeout:30000,maxBuffer:512*1024});
    return JSON.parse(stdout);
  } catch (error) {
    if (error.code==='ENOENT') throw new Error('ffprobe is required to verify indexed media');
    throw new DubSourceMismatch('Indexed file is not a valid media container');
  }
}

export function studioAudioIndex(info,studio,aliases=[studio],requireLabel=false,language='ru') {
  const audio = info.streams.filter(track=>track.codec_type==='audio');
  const named = [];
  const matching = [];
  for (const [index,track] of audio.entries()) {
    const lang = streamLanguage(track.tags?.language);
    if (lang===language) matching.push(index);
    const label=' '+normalName(track.tags?.title)+' ';
    if ((!lang || lang===language) &&
        aliases.some(alias=>label.includes(' '+normalName(alias)+' '))) named.push(index);
  }
  return named.length===1 ? named[0] : (!requireLabel && matching.length===1 ? matching[0] : null);
}
