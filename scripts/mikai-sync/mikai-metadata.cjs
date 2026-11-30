'use strict';

// Public Mikai metadata only. No provider host, embed, license URL, playback
// flag, fallback Shikimori identity, database use or automatic publication.
const origin = 'https://api.mikai.me/public/v1/';
const id = value => Number.isSafeInteger(value) && value > 0 && value <= 100000000;
const kinds = new Set(['voice','sub']);
const clean = (value,max) => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,'').trim().slice(0,max) : '';
const releaseId = value => typeof value === 'string' && /^[a-zA-Z0-9_:-]{1,80}$/.test(value);
const episodeNumber = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 100000 &&
  /^\d+(?:\.\d{1,6})?$/.test(String(v));
function timestamp(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
  const date = value.slice(0,10), start = Date.parse(date);
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0,10) !== date) return NaN;
  return Date.parse(value);
}
const source = ids => {
  if (!id(ids?.mal) || !id(ids.mikai)) return null;
  const slug = typeof ids.slug === 'string' && /^[a-z0-9-]{1,180}$/.test(ids.slug) ? '-'+ids.slug : '';
  return {source:'Mikai',link:'https://mikai.me/anime/'+ids.mikai+slug,malId:ids.mal,mikaiId:ids.mikai};
};
function credited(teams) {
  if (!Array.isArray(teams) || teams.length > 32) return [];
  return teams.flatMap(team => {
    const name = clean(team?.name,120);
    return id(team?.id) && name ? [{ id:team.id,name }] : [];
  });
}
function normalizeTitle(payload, malId, {includeEpisodes = false} = {}) {
  const body = payload?.result;
  const identity = source(body?.anime?.ids);
  if (payload?.ok !== true || !identity || identity.malId !== malId ||
      typeof body.licensed !== 'boolean' || !Array.isArray(body.releases) || body.releases.length > 200)
    throw Error('Unexpected Mikai player identity or schema');
  if (body.anime.isAdult === true) return null;
  const title = {...identity,titleUk:clean(body.anime.titles?.ua,240),licensed:body.licensed,
    licensor:clean(body.license?.licensedBy,120),releases:[]};
  if (title.licensed) return title;
  const seen = new Set();
  for (const release of body.releases) {
    if (!releaseId(release?.id) || !kinds.has(release.kind) || seen.has(release.id)) continue;
    const teams = credited(release.teams);
    if (!teams.length || !Number.isSafeInteger(release.episodesCount) || release.episodesCount < 0) continue;
    const row = {releaseId:release.id,kind:release.kind,language:'uk',teams,reportedEpisodeCount:release.episodesCount};
    if (episodeNumber(release.lastEpisode)) row.reportedLatestEpisode = release.lastEpisode;
    if (Number.isFinite(timestamp(release.updatedAt))) row.updatedAt = new Date(timestamp(release.updatedAt)).toISOString();
    if (includeEpisodes) {
      if (!Array.isArray(release.episodes) || release.episodes.length > 5000)
        throw Error('Unexpected Mikai episode list');
      row.reportedEpisodeNumbers = [...new Set(release.episodes.map(ep=>ep?.number).filter(episodeNumber))]
        .sort((a,b)=>a-b);
    }
    seen.add(row.releaseId);
    title.releases.push(row);
  }
  return title;
}
function normalizeUpdate(raw) {
  const identity = source(raw?.anime?.ids);
  if (!identity || raw.anime.isAdult === true || !releaseId(raw.releaseId) ||
      !kinds.has(raw.kind) || !episodeNumber(raw.episode)) return null;
  const teams = credited(raw.teams);
  if (!teams.length) return null;
  return {...identity,releaseId:raw.releaseId,kind:raw.kind,language:'uk',teams,episode:raw.episode,
    publishedAt:new Date(timestamp(raw.publishedAt)).toISOString()};
}
const eventKey = event => [event.malId,event.mikaiId,event.releaseId,event.kind,event.episode].join('/');
const maxEdgeKeys = 4096;
function readCheckpoint(input,limit) {
  const since = timestamp(input?.since);
  const high = timestamp(input?.high ?? input?.since);
  const page = input?.page ?? 1;
  const previous = input?.seen ?? [], edge = input?.edge ?? previous;
  const validKeys = keys => Array.isArray(keys) && keys.length <= maxEdgeKeys &&
    keys.every(key => typeof key === 'string' && key.length <= 240);
  if (!Number.isFinite(since) || high < since || !Number.isFinite(high) ||
      !Number.isSafeInteger(page) || page < 1 || (page > 1 && input.limit !== limit) || !validKeys(previous) || !validKeys(edge))
    throw Error('A valid Mikai feed checkpoint with an explicit starting since date is required');
  return {since,high,page,seen:new Set(previous),edge:new Set(edge)};
}
function scanPage(payload, checkpoint, limit) {
  if (payload?.ok !== true || payload.page !== checkpoint.page || !Array.isArray(payload.result) ||
      payload.result.length > limit || !Number.isSafeInteger(payload.pages) || payload.pages < 0 ||
      (payload.result.length > 0 && payload.page > payload.pages))
    throw Error('Unexpected Mikai feed page');
  let last = -Infinity;
  const events = [];
  for (const raw of payload.result) {
    const published = timestamp(raw?.publishedAt);
    if (!Number.isFinite(published) || published < last) throw Error('Unexpected Mikai feed timestamp/order');
    last = published;
    if (published < checkpoint.since || published < checkpoint.high) continue;
    const event = normalizeUpdate(raw);
    if (published > checkpoint.high) {
      checkpoint.high = published;
      checkpoint.edge.clear();
    }
    if (!event) continue;
    const key = eventKey(event);
    if ((published === checkpoint.since && checkpoint.seen.has(key)) || checkpoint.edge.has(key)) continue;
    checkpoint.edge.add(key);
    if (checkpoint.edge.size > maxEdgeKeys) throw Error('Mikai feed timestamp bucket exceeded its safe bound');
    events.push(event);
  }
  const iso = t => new Date(t).toISOString();
  const more = checkpoint.page < payload.pages;
  const next = more
    ? {since:iso(checkpoint.since),seen:[...checkpoint.seen],page:checkpoint.page+1,limit,
       high:iso(checkpoint.high),edge:[...checkpoint.edge]}
    : {since:iso(checkpoint.high),seen:[...checkpoint.edge]};
  return {events,next,more};
}
async function boundedJson(response,maxBytes) {
  const length = Number(response.headers?.get('content-length'));
  if (length > maxBytes || !response.body?.getReader) {
    await response.body?.cancel?.().catch(()=>{});
    throw Error('Mikai response body exceeded its safe bound or is missing');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw Error('Mikai response body exceeded its safe bound');
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks,size).toString('utf8'));
}
function makeMikaiMetadataClient({fetchImpl = globalThis.fetch, now = Date.now,
    sleep = ms => new Promise(resolve=>setTimeout(resolve,ms))} = {}) {
  let tail = Promise.resolve(), nextRequest = 0, pausedUntil = 0;
  const retryDelay = (header,time) => {
    if (!header) return 0;
    return /^\d+$/.test(header) ? Number(header)*1000 : Math.max(0,Date.parse(header)-time)||0;
  };
  const pauseError = () => Object.assign(Error('Mikai rate limit'),{status:429,retryAfterMs:Math.max(0,pausedUntil-now())});
  function get(route,maxBytes,notFound = false) {
    const call = tail.then(async () => {
      if (pausedUntil > now()) throw pauseError();
      if (nextRequest > now()) await sleep(nextRequest-now());
      nextRequest = now()+400;
      const response = await fetchImpl(new URL(route,origin),{method:'GET',
        headers:{Accept:'application/json','User-Agent':'KomiAnime/1.0 (+https://komianime.online)'},
        redirect:'error',signal:AbortSignal.timeout(5500)});
      const time = now(), reset = response.headers?.get('x-ratelimit-reset');
      if (response.status === 429 || response.headers?.get('x-ratelimit-remaining') === '0') {
        const delay = Math.max(retryDelay(response.headers?.get('retry-after'),time),
          /^\d+$/.test(reset ?? '') ? Number(reset)*1000 : 0);
        pausedUntil = time + (delay || 60000);
      }
      if (!response.ok) {
        await response.body?.cancel?.().catch(()=>{});
        if (response.status === 429) throw pauseError();
        if (notFound && response.status === 404) return null;
        throw Object.assign(Error('Mikai request failed'),{status:response.status});
      }
      return boundedJson(response,maxBytes);
    });
    tail = call.catch(()=>{});
    return call;
  }
  return {
    async titleByMalId(malId,{includeEpisodes = false} = {}) {
      if (!id(malId)) throw TypeError('Explicit numeric MAL ID required');
      const payload = await get('anime/mal:'+malId+'/player'+(includeEpisodes ? '' : '?episodes=false'),
        includeEpisodes ? 4*1024*1024 : 256*1024,true);
      return payload === null ? null : normalizeTitle(payload,malId,{includeEpisodes});
    },
    async readUpdatesPage(cursor,{limit = 50} = {}) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw TypeError('Invalid Mikai page size');
      const checkpoint = readCheckpoint(cursor,limit);
      // Back up one second: /updates uses a strict since filter; reuse the
      // exact same anchor across page breaks and suppress previously seen ties.
      const query = new URLSearchParams({order:'asc',since:new Date(checkpoint.since-1000).toISOString(),
        page:String(checkpoint.page),limit:String(limit)});
      const payload = await get('updates?'+query,512*1024);
      return scanPage(payload,checkpoint,limit);
    }
  };
}
module.exports = {makeMikaiMetadataClient,normalizeTitle};
