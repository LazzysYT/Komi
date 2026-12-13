import {XMLParser} from 'fast-xml-parser';
import {execFile} from 'node:child_process';
import {mkdir,readdir,stat,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {promisify} from 'node:util';

const exec = promisify(execFile);
const parser = new XMLParser({ignoreAttributes:false,removeNSPrefix:true,processEntities:false,parseTagValue:false});
const indexOrigin = 'https://nyaa.si';
const videoGroups = ['SubsPlease','Erai-raws'];
const studios = [
  ['Студийная Банда',['StudioBand','Студийная Банда']],
  ['Dream Cast',['Dream Cast','DreamCast']],
  ['SHIZA Project',['SHIZA Project','SHIZA']],
  ['AniDUB',['AniDUB']],
];
const maxTorrent = 2_000_000;
const maxRss = 2_000_000;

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

function releaseTitle(raw,aliases,year) {
  if (/\b(?:batch|complete|hardsub|hard\s+sub|pack)\b|\b(?:h265|hevc|x265|av1)\b|комплект/iu.test(raw)) return null;
  const nameAndEpisode = /^\s*(.*?)\s+-\s+(\d{1,4})(?:v\d+)?(?=\s*(?:[\[(]|$|\.mkv\b))/iu.exec(raw)
    || /^\s*(.*?)\s+[\[(](?:(?:эпизод|серия)\s*)?(\d{1,3})(?=\s*(?:[\])]|из\s))/iu.exec(raw);
  if (!nameAndEpisode) return null;
  const releaseYear = nameAndEpisode[1].match(/\b(?:19|20)\d{2}\b/)?.[0];
  if (releaseYear && year && Number(releaseYear)!==year) return null;
  const title = normalName(nameAndEpisode[1].replace(/\[[^\]]*\]/g,'').replace(/\(\s*(?:19|20)\d{2}\s*\)/g,''));
  const episode = Number(nameAndEpisode[2]);
  return episode && aliases.has(title) ? episode : null;
}

function edition(raw) {
  if (/\b(?:blu[ .-]?ray|bd[ .-]?rip|bdrip|bdremux)\b/i.test(raw)) return 'blu-ray';
  if (/\b(?:web[ .-]?dl|web[ .-]?rip)\b/i.test(raw)) return 'web';
  return null;
}

export function nyaaAssets(xml, card, search) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new DubSourceMismatch('Invalid RSS markup declarations');
  const channel = parser.parse(xml)?.rss?.channel;
  if (!channel) throw new DubSourceTemporaryError('Индекс nyaa.si не вернул RSS');
  const items = Array.isArray(channel.item) ? channel.item : channel.item ? [channel.item] : [];
  const aliases = new Set([card.title,card.originalTitle,card.englishTitle].filter(Boolean).map(normalName));
  const year = Number(card.year);
  return items.flatMap(item => {
    const raw = String(item.title || '');
    const episode = releaseTitle(raw,aliases,year);
    const url = URL.parse(String(item.enclosure?.['@_url'] || item.link || ''),indexOrigin);
    if (!episode || !url || url.origin !== indexOrigin || !/^\/download\/\d+\.torrent$/.test(url.pathname) || url.search ||
        !Number.isFinite(Number(item.seeders)) || Number(item.seeders) < 1) return [];
    const isVideo = search.kind === 'video';
    const group = raw.match(/^\[([^\]]+)\]/)?.[1];
    if (isVideo && (!videoGroups.some(label=>normalName(label)===normalName(group)) || !/\b1080p\b/i.test(raw))) return [];
    const titleTokens = ' ' + normalName(raw) + ' ';
    if (!isVideo && !search.labels.some(label=>titleTokens.includes(' '+normalName(label)+' '))) return [];
    const cut = edition(raw) || (isVideo ? 'web' : null);
    return cut ? [{animeId:card.id,episode,url,kind:search.kind,studio:search.studio,offsetMs:0,
      edition:cut,torrent:true,seeders:Number(item.seeders)}] : [];
  }).sort((a,b)=>b.seeders-a.seeders);
}

export async function findIndexedDubs(card) {
  const preferred = /[a-z]/i.test(card.originalTitle || '') ? card.originalTitle : card.englishTitle || card.title;
  const searches = [
    ...videoGroups.map(group=>({kind:'video',query:`${preferred} 1080p`,uploader:group})),
    ...studios.map(([studio,labels])=>({kind:'audio',studio,labels,query:`${card.title} ${labels[0]}`,
      alternate:`${preferred} ${labels[0]}`,year:Number(card.year)})),
  ];
  const assets = [];
  for (const search of searches) {
    for (const query of new Set([search.query,search.alternate,search.year ? `${search.alternate} ${search.year}` : null].filter(Boolean))) {
      const url = new URL(indexOrigin);
      url.search = new URLSearchParams({page:'rss',q:query,c:search.kind==='video'?'1_2':'1_0',f:'0',...(search.uploader?{u:search.uploader}:{})});
      const found = nyaaAssets((await readSource(url,maxRss)).toString('utf8'),card,search);
      assets.push(...found);
      await sleep(450);
      if (found.length) break;
    }
  }
  return assets;
}

export function torrentFile(listing, budget) {
  const files = [...listing.matchAll(/^\s*(\d+)\|([^\r\n]+)\r?\n\s*\|([^\r\n]+)$/gm)];
  const path = files.length===1 ? files[0][2].trim().replace(/^\.[/\\]/,'') : '';
  const size = files[0]?.[3].trim();
  const digits = size?.match(/\(([\d,]+)(?:\s+B)?\)\s*$/)?.[1] || size?.match(/^([\d,]+)\s*B?$/)?.[1];
  const bytes = Number(digits?.replace(/,/g,''));
  if (!path || path!==basename(path) || !/^[^:/\\\u0000-\u001f]+\.(?:mkv|mp4|m4a|aac|flac)$/i.test(path)
      || !Number.isSafeInteger(bytes) || bytes<1 || bytes>budget.remaining)
    throw new DubSourceMismatch('Torrent must contain one media file within the remaining download budget');
  return {path,bytes};
}

export async function downloadTorrent(asset,directory,budget) {
  const executable = process.env.ARIA2C_PATH || 'aria2c';
  const manifest = join(directory,'source.torrent');
  const content = join(directory,'content');
  await mkdir(content,{recursive:true});
  await writeFile(manifest,await readSource(asset.url,maxTorrent),{flag:'wx'});
  const options = {windowsHide:true,timeout:15000,maxBuffer:512*1024,env:{...process.env,LC_ALL:'C'}};
  const clean = ['--no-conf=true','--console-log-level=error','--summary-interval=0'];
  let listing;
  try {
    ({stdout:listing} = await exec(executable,[...clean,'--show-files=true',manifest],options));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('aria2c is required to download indexed releases');
    throw new DubSourceMismatch('Invalid torrent file listing');
  }
  const {path,bytes} = torrentFile(listing,budget);
  try {
    await exec(executable,[...clean,'--seed-time=0','--enable-dht=false','--enable-dht6=false',
      '--bt-enable-lpd=false','--enable-peer-exchange=false','--allow-overwrite=false',
      '--auto-file-renaming=false','--file-allocation=none','--max-tries=2','--timeout=35',
      '--connect-timeout=15','--lowest-speed-limit=32K','--bt-stop-timeout=120',
      '--dir='+content,manifest],{...options,timeout:8*60*1000});
  } catch {
    throw new DubSourceTemporaryError('Torrent transfer did not finish within the download window');
  }
  const names = await readdir(content,{withFileTypes:true});
  const [file] = names;
  if (names.length!==1 || !file.isFile() || file.name!==path) throw new DubSourceMismatch('Unexpected torrent payload');
  const fullPath = join(content,path);
  const info = await stat(fullPath);
  if (info.size!==bytes) throw new DubSourceMismatch('Torrent length does not match its manifest');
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

export function studioAudioIndex(info,studio) {
  const audio = info.streams.filter(track=>track.codec_type==='audio');
  const russian = audio.map((track,index)=>({index,track})).filter(({track})=>/^(?:ru|rus)$/i.test(track.tags?.language || ''));
  const named = russian.filter(({track})=>normalName(track.tags?.title).includes(normalName(studio)));
  return named.length===1 ? named[0].index : russian.length===1 ? russian[0].index : null;
}
