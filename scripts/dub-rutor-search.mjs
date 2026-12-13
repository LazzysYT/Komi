import {parse} from 'parse5';
import {setTimeout as sleep} from 'node:timers/promises';
import {cardAliases,DubSourceTemporaryError,knownEpisodes,movieCard,normalName,readSource,releaseEdition} from './dub-release-search.mjs';

const mirrors = ['https://new-rutor.org','https://rutor.info','https://rutor.is'];
const studioNames = [
  ['Студийная Банда',['Студийная Банда','StudioBand','Studio Band']],
  ['AniDUB',['AniDUB','Ani Dub']],
  ['SHIZA Project',['SHIZA Project','SHIZA']],
  ['Dream Cast',['Dream Cast','DreamCast']],
  ['AniStar',['AniStar','Ani Star']],
  ['Jam Club',['Jam Club','JamClub']],
];

function* descendants(node) {
  yield node;
  for (const child of node.childNodes || []) yield* descendants(child);
}

const attr = (node,name)=>node.attrs?.find(attribute=>attribute.name===name)?.value;
const text = node=>[...descendants(node)].filter(child=>child.nodeName==='#text').map(child=>child.value).join(' ').trim();

export function publicMagnet(value) {
  const url = URL.parse(value);
  if (!url || url.protocol!=='magnet:' || url.pathname) return null;
  const hashes = url.searchParams.getAll('xt');
  if (hashes.length!==1 || !/^urn:btih:(?:[a-f\d]{40}|[a-z2-7]{32})$/i.test(hashes[0])) return null;
  const magnet = new URL('magnet:');
  magnet.searchParams.set('xt',hashes[0].toLowerCase());
  for (const tracker of new Set(url.searchParams.getAll('tr').slice(0,12))) {
    const link = URL.parse(tracker);
    if (link && ['udp:','https:','http:'].includes(link.protocol) && !link.username && !link.password
        && /^(?:[a-z\d-]+\.)+[a-z]{2,}$/i.test(link.hostname)
        && !/\.(?:local|localhost|internal|test|invalid)$/i.test(link.hostname)) {
      magnet.searchParams.append('tr',link.href);
    }
  }
  return magnet;
}

function studiosIn(title) {
  const tokens = ' '+normalName(title)+' ';
  return studioNames.filter(([,aliases])=>aliases.some(alias=>tokens.includes(' '+normalName(alias)+' ')));
}

function rutorRelease(raw,card) {
  const foundStudios = studiosIn(raw);
  const edition = releaseEdition(raw);
  if (!foundStudios.length || !edition) return [];
  const year = raw.match(/[(\[]((?:19|20)\d{2})(?:\s*[-–]\s*(?:19|20)\d{2})?[)\]]/)?.[1];
  if (year && Number(card.year) && Number(year)!==Number(card.year)) return [];
  const seasonValue = raw.match(/(?:сезон|season)\s*(\d{1,2})|(?:^|[\s[(])S(\d{1,2})(?!\d)/iu);
  const season = Number(seasonValue?.[1] || seasonValue?.[2]);
  const seasonPack = raw.match(/[[(]S?(\d{1,2})\s*[-–—]\s*S?(\d{1,2})(?=\s*(?:x|\+|[\])]))/iu);
  const selectedSeason = card.seasonNumber || 1;
  if (seasonPack && (selectedSeason<Number(seasonPack[1]) || selectedSeason>Number(seasonPack[2]))) return [];
  if (!seasonPack && season && season!==selectedSeason) return [];
  if (!seasonPack && !season && /[[(][^\])]*\b(?:ova|oad|specials?)\b/iu.test(raw) && !movieCard(card)) return [];
  const head = raw.split(/\s*\||\s*[[(]|\s+(?:WEB[ .-]?(?:DL|Rip)|BD[ .-]?Rip|BDRemux|Blu[ .-]?Ray)\b/iu)[0];
  const aliases = new Set(cardAliases(card).map(normalName));
  if (!head.split(/\s+\/\s+/).map(normalName).some(name=>aliases.has(name))) return [];
  const episodes = raw.match(/(?:серия|серии|серий|эпизод(?:ы|ов)?|episodes?)\s*[:№]?\s*(\d{1,4})(?:\s*[-–—~]\s*(\d{1,4}))?/iu)
    || raw.match(/\bS\d{1,2}\s*E(\d{1,4})(?:\s*[-–—~]\s*E?(\d{1,4}))?/iu)
    || raw.match(/[[(](\d{1,3})\s*[-–—~]\s*(\d{1,3})(?=[\s\])])/u);
  const seasonEpisodes = knownEpisodes(card);
  const start = Number(episodes?.[1]);
  const end = Number(episodes?.[2] || episodes?.[1]);
  let numbers = seasonPack ? seasonEpisodes : start>0 && end>=start && end<=1500
    ? (seasonEpisodes.length ? seasonEpisodes.filter(number=>number>=start && number<=end) :
      Array.from({length:end-start+1},(_,offset)=>start+offset))
    : season ? seasonEpisodes : [];
  const movie = movieCard(card);
  if (movie) numbers = [1];
  return foundStudios.flatMap(([studio,studioAliases])=>numbers.map(episode=>({
    episode,studio,studioAliases,edition,movie,batch:!movie && (Boolean(seasonPack) || start!==end || !start),
    multiSeason:Boolean(seasonPack),requireStudioLabel:foundStudios.length>1,
  })));
}

export function rutorAssets(html,card,mirror) {
  const document = parse(html);
  const results = [];
  for (const row of descendants(document)) {
    if (row.tagName!=='tr') continue;
    const links = [...descendants(row)].filter(node=>node.tagName==='a');
    const title = links.find(link=>/^(?:https?:\/\/[^/]+)?\/torrent\/\d+/i.test(attr(link,'href') || ''));
    const magnet = links.map(link=>attr(link,'href')).find(href=>href?.startsWith('magnet:'));
    if (!title) continue;
    const parsedMagnet = publicMagnet(magnet);
    const titlePath = /^\/torrent\/\d+(?:\/[^?#]*)?$/.test(attr(title,'href') || '') ? attr(title,'href') : null;
    const detailUrl = mirror && titlePath ? new URL(titlePath.replace(/\/?$/,'/'),mirror) : null;
    if (!parsedMagnet && !detailUrl) continue;
    for (const release of rutorRelease(text(title),card)) {
      results.push({...release,animeId:card.id,seasonNumber:card.seasonNumber || 1,kind:'audio',
        offsetMs:0,torrent:true,magnet:true,rutor:true,url:parsedMagnet,detailUrl});
    }
  }
  return results;
}

let activeMirror;

function russianHtml(body) {
  try { return new TextDecoder('utf-8',{fatal:true}).decode(body); }
  catch { return new TextDecoder('windows-1251').decode(body); }
}

export function rutorDetailMagnet(html) {
  const page = parse(html);
  const primary = [...descendants(page)].find(node=>attr(node,'id')==='download');
  const links = [...descendants(primary || page)].filter(node=>node.tagName==='a')
    .map(link=>publicMagnet(attr(link,'href'))).filter(Boolean);
  const hashes = new Map(links.map(link=>[link.searchParams.get('xt'),link]));
  return hashes.size===1 ? [...hashes.values()][0] : null;
}

export async function findRutorDubs(card) {
  const queries = [...new Set([Number(card.year) ? `${card.title} ${card.year}` : card.title,card.title])];
  const found = new Map();
  const detailCache = new Map();
  for (const query of queries) {
    let success = false;
    for (const mirror of new Set([activeMirror,...mirrors].filter(Boolean))) {
      try {
        const url = new URL('/search/0/0/010/0/'+encodeURIComponent(query)+'/',mirror);
        const html = russianHtml(await readSource(url,3_000_000));
        if (!/rutor/i.test(html) || /just a moment|checking your browser|captcha verification/i.test(html))
          continue;
        for (const asset of rutorAssets(html,card,mirror)) {
          const detail = asset.detailUrl?.href;
          if (!asset.url && detail && !detailCache.has(detail) && detailCache.size<10) {
            try {
              detailCache.set(detail,rutorDetailMagnet(russianHtml(await readSource(asset.detailUrl,2_000_000))));
            } catch (error) {
              if (!(error instanceof DubSourceTemporaryError)) throw error;
              detailCache.set(detail,null);
            }
            await sleep(500);
          }
          const magnet = asset.url || detailCache.get(detail);
          if (magnet) {
            const key = [magnet.searchParams.get('xt'),asset.studio,asset.episode].join('|');
            found.set(key,{...asset,url:magnet});
          }
        }
        activeMirror = mirror;
        success = true;
        break;
      } catch (error) {
        if (!(error instanceof DubSourceTemporaryError)) throw error;
      }
    }
    if (!success) throw new DubSourceTemporaryError('Открытая поисковая выдача RuTor недоступна');
    await sleep(500);
  }
  return [...found.values()];
}
