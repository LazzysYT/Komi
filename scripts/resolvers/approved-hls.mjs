// Partner API resolver: public, stable HTTPS manifests only. No player scraping or proxy.
const allowedLanguages = new Set(['uk', 'ru', 'ja']);
const titleKey = value => typeof value === 'string'
  ? value.normalize('NFKC').toLocaleLowerCase('uk').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : '';
const id = n => Number.isSafeInteger(n) && n > 0;
const studioName = s => typeof s === 'string' && s.trim() && s.trim().length <= 100 && !/[\u0000-\u001f\u007f"]/u.test(s);
const waitDefault = ms => new Promise(resolve => setTimeout(resolve, ms));

export function readPartnerConfig(raw) {
  if (!raw?.trim()) return [];
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length > 10) throw Error('External HLS requires a list of up to 10 partner APIs');
  const names = new Set();
  return rows.map(row => {
    if (!row || !/^[a-z][a-z0-9-]{1,39}$/.test(row.id) || names.has(row.id) ||
        row.delivery !== 'direct-hls' || typeof row.permission !== 'string' || !row.permission.trim())
      throw Error('Expected distinct provider IDs and confirmed direct-HLS permission');
    names.add(row.id);
    const api = checkedUrl(row.endpoint);
    if (api.search) throw Error('Partner API endpoint must not include credentials or a query string');
    if (!Array.isArray(row.origins) || !row.origins.length || row.origins.length > 10) throw Error('Expected allowed CDN origins');
    const origins = new Set(row.origins.map(origin => {
      const u = checkedUrl(origin);
      if (u.pathname !== '/' || u.search) throw Error('Expected exact CDN origins');
      return u.origin;
    }));
    return {id: row.id, api: api.href, origins};
  });
}

export function checkedUrl(value, origins, base) {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\\\u007f]/u.test(value)) throw Error('Invalid partner URL');
  const u = new URL(value, base);
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash ||
      !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(u.hostname) ||
      /(?:^|\.)(?:localhost|local|internal|test|invalid)$/i.test(u.hostname) ||
      (origins && !origins.has(u.origin))) throw Error('Partner URL outside allowed HTTPS origins');
  return u;
}

export function matchesTitle(row, target) {
  // A contradictory authoritative ID always beats even an exact title match.
  if (row.shikimori_id != null) return id(row.shikimori_id) && row.shikimori_id === target.id;
  if (!Number.isInteger(target.year) || target.year < 1900 || target.year !== row.year) return false;
  const keys = new Set((Array.isArray(target.names) ? target.names : []).map(titleKey).filter(Boolean));
  return Array.isArray(row.names) && row.names.some(name => keys.has(titleKey(name)));
}

function delayHeader(value) {
  if (!value) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n * 1000) : Math.max(0, (Date.parse(value) || 0) - Date.now());
}

export function createPartnerReader({request = fetch, wait = waitDefault, interval = 600} = {}) {
  let next = 0; // Each worker calls this reader serially.
  return async function read(url, {method = 'GET', maxBytes = 256 * 1024, origin} = {}) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const left = next - Date.now();
      if (left > 0) await wait(left);
      next = Date.now() + interval;
      const res = await request(url, {
        method, redirect: 'error', signal: AbortSignal.timeout(6500), headers: origin ? {Origin:origin} : {},
      });
      if (!res.ok) {
        const retry = delayHeader(res.headers.get('retry-after'));
        await res.body?.cancel();
        const e = Object.assign(Error('Partner request returned HTTP ' + res.status), {status:res.status});
        if (![408,425,429,500,502,503,504].includes(res.status) || attempt === 2 || retry > 30_000) throw e;
        const ms = Math.max(retry, 800 * 2**attempt);
        next = Date.now() + Math.max(ms, interval);
        continue;
      }
      if (origin && !['*',origin].includes(res.headers.get('access-control-allow-origin'))) {
        await res.body?.cancel(); throw Error('Playback CORS rejected');
      }
      if (method === 'HEAD') return res.headers;
      const len = Number(res.headers.get('content-length'));
      if (len > maxBytes || !res.body) { await res.body?.cancel(); throw Error('Partner response is empty or exceeds the size limit'); }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let bytes = 0, text = '';
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > maxBytes) throw Error('Partner response exceeds the size limit');
          text += decoder.decode(chunk.value, {stream:true});
        }
      } finally { await reader.cancel().catch(() => {}); }
      return text + decoder.decode();
    }
  };
}
function attributes(value) {
  return Object.fromEntries([...value.matchAll(/(?:^|,)([A-Z0-9-]+)=("(?:[^"\r\n]*)"|[^,\r\n]+)/g)]
    .map(([,k,v]) => [k, v.startsWith('"') ? v.slice(1,-1) : v.trim()]));
}

function playlistLines(body) {
  if (typeof body !== 'string' || !/^#EXTM3U\r?\n/.test(body)) throw Error('Expected HLS playlist');
  return body.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
}

function localUri(value, base, origins) {
  // Only stable unsigned manifests and objects accepted; expiring or per-session URLs are not persisted.
  const u = checkedUrl(value, origins, base);
  if (u.search) throw Error('Signed or variable media URL not supported');
  return u;
}

const secureMediaTags = /^(?:#EXT-X-(?:SESSION-KEY|KEY|DEFINE|IMAGE-STREAM-INF|CONTENT-STEERING|I-FRAME-STREAM-INF|PART|PRELOAD-HINT|RENDITION-REPORT))(?::|$)/;
async function inspectMedia(url, read, origins, origin, lines) {
  lines ??= playlistLines(await read(url, {origin}));
  if (!lines.includes('#EXT-X-ENDLIST') || !lines.some(x=>x.startsWith('#EXTINF:'))) throw Error('Expected finite episode VOD');
  const objects = [];
  for (const line of lines) {
    if (secureMediaTags.test(line) || line.startsWith('#EXT-X-STREAM-INF')) throw Error('Episode requires unsupported HLS features');
    if (!line.startsWith('#')) objects.push(localUri(line,url,origins));
    else if (line.startsWith('#EXT-X-MAP:')) {
      const init = attributes(line.split(':').slice(1).join(':')).URI;
      const h = await read(localUri(init,url,origins),{method:'HEAD',origin});
      if (!(Number(h.get('content-length')) > 0)) throw Error('Episode initialization missing');
    } else if (/\bURI=/u.test(line)) throw Error('Unknown HLS URI tag');
  }
  if (!objects.length) throw Error('Episode has no media');
  for (const n of new Set([0, Math.floor(objects.length/2), objects.length-1])) {
    const h = await read(objects[n],{method:'HEAD',origin});
    if (!(Number(h.get('content-length')) > 0)) throw Error('Episode media unavailable');
  }
}

export async function validatePartnerHls(value, {cdn, read, origin, singleVoice}) {
  const url = localUri(value, undefined, cdn);
  if (!url.pathname.endsWith('.m3u8')) throw Error('Expected direct m3u8 URL');
  const lines = playlistLines(await read(url,{origin}));
  const variants = [], groups = new Map();
  for (const [i,line] of lines.entries()) {
    if (secureMediaTags.test(line)) throw Error('External DRM, tokens, or dynamic HLS are not supported');
    if (line.startsWith('#EXT-X-MEDIA:')) {
      const a = attributes(line.slice('#EXT-X-MEDIA:'.length));
      if (a.TYPE !== 'AUDIO' || !a['GROUP-ID'] || !studioName(a.NAME) || !allowedLanguages.has(a.LANGUAGE)) throw Error('Unsupported HLS media rendition');
      const g = groups.get(a['GROUP-ID']) ?? [];
      const path = localUri(a.URI,url,cdn);
      g.push({studio:a.NAME.trim(),lang:a.LANGUAGE, is_default:a.DEFAULT==='YES', path});
      groups.set(a['GROUP-ID'],g);
    } else if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const a = attributes(line.slice('#EXT-X-STREAM-INF:'.length));
      if (!lines[i+1] || lines[i+1].startsWith('#')) throw Error('Invalid variant');
      if (a.CODECS && !/(?:^|,)\s*avc[13]\./i.test(a.CODECS)) throw Error('Variant does not declare compatible H.264 video');
      variants.push({audio:a.AUDIO,path:localUri(lines[i+1],url,cdn)});
    } else if (/\bURI=/u.test(line) && !line.startsWith('#EXT-X-MAP:')) throw Error('Unknown HLS URI tag');
  }
  if (variants.length > 4 || [...groups.values()].flat().length > 6) throw Error('Manifest rendition budget exceeded');
  const variantsWithSeparateAudio = variants.filter(x=>x.audio);
  const groupIds = new Set(variantsWithSeparateAudio.map(x=>x.audio));
  let voices = [];
  if (groupIds.size) {
    if (groupIds.size !== 1 || variants.length !== variantsWithSeparateAudio.length || groups.size !== 1) throw Error('Mixed audio groups would mislabel playback');
    const group = groups.get([...groupIds][0]);
    if (!group?.length || group.filter(x=>x.is_default).length !== 1 ||
        new Set(group.map(x=>x.lang+':'+x.studio)).size !== group.length) throw Error('Invalid or ambiguous audio renditions');
    for (const voice of group) await inspectMedia(voice.path,read,cdn,origin);
    voices = group.map(({path, ...voice})=>voice);
  } else {
    if (groups.size || !studioName(singleVoice?.studio) || !['uk','ru'].includes(singleVoice.lang)) throw Error('Missing precise single-track language and studio');
    voices = [{studio:singleVoice.studio.trim(),lang:singleVoice.lang,is_default:true}];
  }
  if (variants.length) for (const variant of variants) await inspectMedia(variant.path, read, cdn, origin);
  else await inspectMedia(url, read, cdn, origin, lines);
  return {master:url.href, voices};
}

export function createHlsResolver({providers, read = createPartnerReader(), origin = 'https://komianime.online'}) {
  return async function resolve(target) {
    if (!id(target?.id) || (target.episode != null && (!id(target.episode) || target.episode > 10000))) throw Error('Expected a catalogue Shikimori ID and an optional positive episode');
    const matches = [], issues = [];
    for (const provider of providers) {
      const endpoint = new URL(provider.api);
      endpoint.searchParams.set('shikimori_id',String(target.id));
      if (target.episode != null) endpoint.searchParams.set('episode',String(target.episode));
      if (Number.isInteger(target.year)) endpoint.searchParams.set('year',String(target.year));
      for (const title of (target.names ?? []).filter(x=>typeof x==='string').slice(0,3))
        endpoint.searchParams.append('title',title.slice(0,150));
      let items;
      try {
        items = JSON.parse(await read(endpoint)).items;
        if (!Array.isArray(items) || items.length > 100) throw Error('Unexpected or unbounded partner results');
      } catch (e) { issues.push({provider:provider.id,code:e.status ?? 'index_error'}); continue; }
      // Exact ID wins. Title/year fallback cannot select from multiple provider releases.
      const rows = items.filter(x=>x && matchesTitle(x,target) && x.playback_allowed===true &&
        x.copyright_blocked!==true && x.geo_blocked!==true && typeof x.release_id==='string' && x.release_id.trim() &&
        id(x.episode) && x.episode<=10000 && (target.episode==null || target.episode===x.episode));
      const exact = rows.filter(x=>x.shikimori_id===target.id);
      const candidates = exact.length ? exact : rows;
      if (new Set(candidates.map(x=>x.release_id)).size > 1) { issues.push({provider:provider.id,code:'ambiguous_release'}); continue; }
      const seen = new Set();
      for (const row of candidates) {
        if (seen.has(row.episode)) continue;
        try {
          const checked = await validatePartnerHls(row.master, {cdn:provider.origins, read, origin, singleVoice:row.voice});
          if (!checked.voices.some(v=>['uk','ru'].includes(v.lang))) continue;
          matches.push({provider:provider.id,animeId:target.id,episode:row.episode,...checked});
          seen.add(row.episode);
        } catch (e) { issues.push({provider:provider.id,code:e.status ?? 'invalid_hls'}); }
      }
    }
    return {matches,issues};
  };
}
