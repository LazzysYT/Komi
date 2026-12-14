/* Public home preview, never contains user identity, progress or private data.
 * A bounded, TTL-limited cache makes repeat loads paint a real, complete
 * featured selection instead of the first 48 lowest-ID catalog rows.
 */
(function (root) {
  'use strict';
  const KEY = 'komi.public.home.preview.v4';
  // Delete only this feature's old snapshots; do not touch progress, auth, or v4.
  for (const name of ['localStorage','sessionStorage']) {
    try {
      const storage = root[name];
      if (storage) for (const version of [1,2,3]) storage.removeItem('komi.public.home.preview.v'+version);
    } catch { /* Storage can be disabled or unavailable in a worker. */ }
  }
  const TTL = 72 * 60 * 60 * 1000;
  const MAX_ITEMS = 150;
  const cleanText = (value, max = 400) => String(value == null ? '' : value).slice(0, max);
  const safeUrl = value => typeof value === 'string' && /^https:\/\/[^\s]+$/i.test(value) ? value.slice(0, 2048) : '';
  const score = a => Number(a?.shikiRating) || 0;
  const updated = a => Date.parse(a?.lastEpisodeAddedAt || '') || 0;
  const id = a => String(a?.id ?? a?.anime_id ?? a?.shikimori_id ?? a?.shikimoriId ?? '');
  const validId = a => /^[1-9][0-9]{0,14}$/.test(id(a));
  const episodeCount = a => Math.max(0, Number(a?.episodeCount) || 0);
  const year = (a, yearFn) => Number(yearFn(a)) || 0;
  const type = (a, typeFn) => typeFn(a);
  const countFields = ['mainEpisodeCount','extraEpisodeCount'];
  const releaseNumberFields = ['lastEpisodeNumber','lastEpisodeSeason','nextEpisodeNumber','episodesAired','totalEpisodes'];
  const posterFields = [['poster_url','posterUrl'], ['shikimori_poster','shikimoriPoster'], ['kodik_poster','kodikPoster'], ['cover_url','coverUrl']];
  const normalizePoster = typeof module === 'object' && module.exports
    ? require('./poster-cache-client').normalizeHomePosterUrl
    : value => root.komiNormalizeHomePosterUrl ? root.komiNormalizeHomePosterUrl(value) : safeUrl(value);
  const cleanDescription = typeof module === 'object' && module.exports
    ? require('./anime-description').synopsis : (animeId, value) => root.KomiDescription?.synopsis?.(animeId,value) ?? root.KomiDescription?.clean(value) ?? String(value ?? '').trim();
  function safeCard(a) {
    if (!validId(a)) return null;
    const card = {
      id: id(a), shikimoriId: Number(a.shikimori_id || a.shikimoriId || id(a)),
      ...(a.title_ua||a.title_uk||a.titleUkrainian||a.titleUa||a.titleUk ? {title_ua:cleanText(a.title_ua||a.title_uk||a.titleUkrainian||a.titleUa||a.titleUk,240)} : {}),
      ...(a.description_ua||a.description_uk||a.desc_ua||a.descriptionUkrainian ? {description_ua:cleanText(a.description_ua||a.description_uk||a.desc_ua||a.descriptionUkrainian,1800)} : {}),
      title: cleanText(a.title, 240), originalTitle: cleanText(a.originalTitle, 240),
      poster: normalizePoster(a.poster), banner: normalizePoster(a.banner),
      year: cleanText(a.year, 8), type: cleanText(a.type, 24),
      genres: (Array.isArray(a.genres) ? a.genres : []).slice(0, 10).map(g => cleanText(g, 50)),
      shikiRating: Number.isFinite(Number(a.shikiRating)) ? Number(a.shikiRating) : 0,
      episodeCount: episodeCount(a),
      lastEpisodeAddedAt: cleanText(a.lastEpisodeAddedAt || a.last_episode_at, 50),
      nextEpisodeAt: cleanText(a.nextEpisodeAt || a.next_episode_at, 50),
      syncStatus: cleanText(a.syncStatus, 24),
      scheduleSource: cleanText(a.scheduleSource, 80),
      komiCardUpdatedAt: cleanText(a.komiCardUpdatedAt, 50),
      desc: cleanDescription(id(a), a.desc),
      ...(a.komiFullDescription === true || a.komiDetailsLoaded === true ? {komiFullDescription:true} : {}),
      screenshots: (Array.isArray(a.screenshots) ? a.screenshots : []).slice(0, 2).map(safeUrl).filter(Boolean),
      episodes: []
    };
    // Preserve only the optional public poster fields already present in
    // the input. The bounded RPC selection and schema do not change.
    const retainedPosters = new Set([card.poster]);
    for (const [key, alias] of posterFields) {
      const candidate = normalizePoster(a[key]) || normalizePoster(a[alias]);
      if (candidate && (key === 'poster_url' || !retainedPosters.has(candidate))) {
        retainedPosters.add(candidate);
        card[key] = candidate;
      }
    }
    // A v4 card with usable artwork always carries the resolved primary URL.
    // Keep the same priority as homePosterSource and preserve same-title backups.
    card.poster_url ||= card.poster || card.shikimori_poster || card.kodik_poster || card.cover_url || card.banner;
    if (!card.poster_url) delete card.poster_url;
    // Same nullish precedence and YYYY-MM prefix as the recommendation
    // comparator. Do not cache a longer or arbitrary upstream string.
    const aired = /^\d{4}-\d{2}/.exec(String(a.airedOn ?? a.aired_on ?? a.airDate ?? ''));
    if (aired) card.airedOn = aired[0];
    if (countFields.every(key=>Number.isSafeInteger(a[key])&&a[key]>=0&&a[key]<=2147483647))
      for (const key of countFields) card[key]=a[key];
    if (a.komiCvhSourceChecked === true) card.komiCvhSourceChecked = true;
    for (const key of releaseNumberFields) {
      const value = a[key] ?? a[key.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase())] ??
        (key === 'lastEpisodeNumber' ? a.lastEpisode : key === 'totalEpisodes' ? a.episodes : undefined);
      if ((typeof value === 'number' || typeof value === 'string') &&
          /^[1-9][0-9]{0,4}$/.test(String(value))) card[key] = Number(value);
    }
    return card;
  }
  // Keep the homepage and cached preview on the same featured selection.
  // Upcoming, unrated titles without episodes were producing an empty hero.
  function featured(catalog, yearFn, now = Date.now()) {
    if (!Array.isArray(catalog) || typeof yearFn !== 'function') return [];
    const currentYear = new Date(now).getFullYear();
    const candidates = [];
    for (const a of catalog) {
      if (!validId(a) || !(safeUrl(a.banner) || safeUrl(a.poster))) continue;
      const y=year(a,yearFn), rating=score(a);
      if (y<2000 || y>currentYear || rating<=0) continue;
      candidates.push({anime:a,year:y,rating,count:episodeCount(a),id:Number(id(a))});
    }
    const available = candidates.filter(a => a.count > 0 && a.rating >= 7);
    const eligible = available.length >= 5 ? available :
      candidates.filter(a => a.rating >= 7);
    const sorted = (eligible.length ? eligible : candidates).sort((a,b) =>
      b.year - a.year || b.rating - a.rating || a.id - b.id);
    return sorted.slice(0,5).map(a=>a.anime);
  }
  function sample(catalog, yearFn, typeFn, now = Date.now()) {
    if (!Array.isArray(catalog) || typeof yearFn !== 'function' || typeof typeFn !== 'function') return [];
    const all = catalog.filter(validId);
    if (!all.length) return [];
    // Compute expensive date/year/type keys once, not for each sort comparison.
    const recentThreshold=now-30*86400000;
    const metadata=all.map(anime=>{
      const date=updated(anime), rating=score(anime);
      return {anime,year:year(anime,yearFn),type:type(anime,typeFn),
        count:episodeCount(anime),rating,date,popular:(date>recentThreshold?2:0)+rating/10};
    });
    const byScore=(a,b)=>b.rating-a.rating;
    const byYear=(a,b)=>b.year-a.year||byScore(a,b);
    const byUpdated=(a,b)=>b.date-a.date;
    const best=(items,compare,limit)=>items.sort(compare).slice(0,limit).map(x=>x.anime);
    const thisYear=new Date(now).getFullYear();
    const groups=[
      featured(all,yearFn,now),
      best(metadata.filter(a=>safeUrl(a.anime.poster)),byYear,7),
      best(metadata.filter(a=>a.rating>0),byScore,18),
      best(metadata.filter(a=>a.year===thisYear),(a,b)=>byUpdated(a,b)||byScore(a,b),18),
      best(metadata.filter(a=>a.rating>0),(a,b)=>b.popular-a.popular,18),
      best(metadata.filter(a=>a.date>0),byUpdated,18),
      best(metadata.filter(a=>a.type==='Сериал'&&a.count>0&&a.count<=13&&a.rating>=7),byScore,18),
      best(metadata.filter(a=>a.type==='Фильм'),byScore,14),
      all.slice(0,22)
    ];
    const feed = root.KomiHomeDiscovery?.publicFeedCandidates(all, now) || [];
    const seen = new Set(), picked = [];
    collect: for (const group of [feed,...groups]) for (const item of group) {
      const key = id(item);
      if (seen.has(key)) continue;
      const card = safeCard(item);
      if (!card) continue;
      seen.add(key);
      picked.push(card);
      if (picked.length >= MAX_ITEMS) break collect;
    }
    // Restore canonical scan order only for selected records so stable ties
    // resolve the same way live and from storage.
    const byId = new Map(picked.map(card => [card.id,card]));
    const ordered = [];
    for (const anime of all) {
      const key = id(anime), card = byId.get(key);
      if (!card) continue;
      ordered.push(card);
      byId.delete(key);
      if (!byId.size) break;
    }
    return ordered;
  }
  function read() {
    try {
      const raw = root.localStorage?.getItem(KEY);
      if (!raw || raw.length > 500000) return null;
      const value = JSON.parse(raw);
      if (value?.version !== 4 || !Number.isFinite(value.savedAt) ||
          value.savedAt > Date.now() || Date.now() - value.savedAt > TTL ||
          !Array.isArray(value.items) || value.items.length < 5 ||
          value.items.length > MAX_ITEMS) return null;
      const items = value.items.map(safeCard).filter(Boolean);
      return items.length >= 5 ? items : null;
    } catch { return null; }
  }
  function persist(items) {
    if (!Array.isArray(items) || items.length < 5 || items.length > MAX_ITEMS) return;
    try {
      root.localStorage?.setItem(KEY, JSON.stringify({version:4,savedAt:Date.now(),items}));
    } catch {
      // Quota/private browsing must never interrupt the live catalog.
    }
  }
  function write(catalog, yearFn, typeFn) {
    if (!Array.isArray(catalog) || catalog.length < 48) return;
    try { persist(sample(catalog,yearFn,typeFn)); } catch {}
  }
  const api = {read, write, sample, featured, persist, safeCard, KEY};
  root.KomiHomeSnapshot = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
