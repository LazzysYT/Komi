/* Strict public-poster URL allowlist shared by browser and Vercel Function.
 * Browser images use a public resizing CDN; the bounded /api/poster endpoint
 * stays available for legacy clients. Unknown providers stay unchanged.
 * Keep this as a plain JS file (no new build dependencies).
 */
(function (root) {
  'use strict';
  const sourceHosts = new Set(['shikimori.io','shikimori.one','s4.anilist.co']);
  const shikimoriUpload = /^\/uploads\/poster\/animes\/[1-9]\d{0,11}\/[A-Za-z0-9_-]{3,120}\.(?:jpe?g|png|webp|avif)$/i;
  const shikimoriLegacy = /^\/system\/animes\/(?:preview|original)\/[1-9]\d{0,11}\.(?:jpe?g|png|webp)$/i;
  const anilistCover = /^\/file\/anilistcdn\/media\/anime\/cover\/(?:large|medium|extraLarge)\/[A-Za-z0-9_-]{3,150}\.(?:jpe?g|png|webp|avif)$/i;
  function validatePosterSource(raw) {
    if (typeof raw !== 'string' || raw.length > 1024 || raw.length < 20) return '';
    let url;
    try { url = new URL(raw); } catch { return ''; }
    if (url.protocol !== 'https:' || !sourceHosts.has(url.hostname) ||
        url.username || url.password || url.port || url.hash) return '';
    const path = url.pathname;
    if (url.hostname === 's4.anilist.co') {
      if (!anilistCover.test(path) || url.search) return '';
    } else {
      if (!shikimoriUpload.test(path) && !shikimoriLegacy.test(path)) return '';
      // Legacy Shikimori poster version parameter is a bare timestamp.
      if (url.search && !/^\?\d{1,15}$/.test(url.search)) return '';
    }
    return url.href;
  }
  function cachedPosterUrl(raw, width) {
    const checked = validatePosterSource(raw);
    if (!checked) return String(raw || '');
    // Only public, allowlisted anime art may reach the external CDN.
    // Catalog cards use 360 px; full-size banners explicitly request 1280 px.
    const size = [768,1280].includes(Number(width)) ? Number(width) : 360;
    return 'https://wsrv.nl/?url=' + encodeURIComponent(checked) + '&w=' + size + '&output=webp';
  }
  function catalogPosterUrl(raw) {
    const checked = validatePosterSource(raw);
    const anilist = /^https:\/\/s4\.anilist\.co\/file\/anilistcdn\/media\/anime\/cover\/(?:large|medium)\//;
    if (!anilist.test(checked)) return cachedPosterUrl(raw);
    // New-style AniList covers use the same file name at both sizes. Keep
    // the original as the image fallback for unavailable medium variants.
    return checked.replace(/\/large\/(bx\d+-[A-Za-z0-9_-]+\.(?:jpe?g|png|webp|avif))$/i,'/medium/$1');
  }
  // Social preview crawlers need a stable first-party URL. Keep that
  // low-volume server-side path separate from browser image traffic.
  function posterApiUrl(raw) {
    const checked = validatePosterSource(raw);
    return checked ? '/api/poster?src=' + encodeURIComponent(checked) : String(raw || '');
  }
  const catalogPosterPlaceholder = '/anime-artwork.svg';
  const unavailablePosterLabel = 'Постер недоступен';
  // These candidates are browser image requests only. This function must not
  // broaden the origin/path allowlist for the proxy above.
  function normalizeHomePosterUrl(raw) {
    if (typeof raw !== 'string' || raw.length > 2048) return '';
    let source = raw.trim();
    if (/\s|["'<>\\]/.test(source)) return '';
    if (source.startsWith('//')) source = 'https:' + source;
    else if (/^http:\/\//i.test(source)) source = 'https:' + source.slice(5);
    else if (source.startsWith('/')) return validatePosterSource('https://shikimori.io' + source);
    if (!/^https:\/\//i.test(source)) return '';
    try {
      const url = new URL(source);
      const host = url.hostname.replace(/\.$/, '');
      if (url.username || url.password || url.port || url.hash ||
          !host.includes('.') || /^\d+(?:\.\d+){3}$/.test(host) ||
          /\.(?:localhost|local|internal|home\.arpa)$/i.test(host)) return '';
      return url.href;
    } catch { return ''; }
  }
  function homePosterSource(anime, {catalog = false} = {}) {
    const sources = new Set([anime?.poster_url, anime?.posterUrl, anime?.poster,
      anime?.shikimori_poster, anime?.shikimoriPoster, anime?.kodik_poster,
      anime?.kodikPoster, anime?.cover_url, anime?.coverUrl, anime?.coverImage?.extraLarge, anime?.coverImage?.large,
      anime?.coverImage?.medium, anime?.image?.original, anime?.image?.preview, anime?.images?.jpg?.large_image_url,
      anime?.banner]);
    const urls = [...new Set([...sources].map(normalizeHomePosterUrl).filter(Boolean))];
    const source = urls.shift();
    if (!source) return {preferred:catalogPosterPlaceholder, direct:'', original:'', alternates:[]};
    const preview = /^https:\/\/shikimori\.(?:one|io)\/system\/animes\/original\/[0-9]+\.jpg(?:\?[0-9]+)?$/i.test(source);
    const rendition = preview ? source.replace('/system/animes/original/', '/system/animes/preview/') : source;
    // Original covers preserve detail at 2x pixel density. A CDN failure
    // must not discard the publisher URL or a supplied secondary cover.
    const nativeCover = !catalog && source.startsWith('https://s4.anilist.co/file/anilistcdn/media/anime/cover/');
    const preferred = nativeCover ? source : (catalog ? catalogPosterUrl : cachedPosterUrl)(rendition);
    if (nativeCover) urls.push(catalogPosterUrl(source),cachedPosterUrl(source));
    return {
      preferred, direct:preferred !== rendition ? rendition : '',
      original:preview ? source : '',
      alternates:urls.filter(url => url !== rendition && url !== preferred).slice(0, 5)
    };
  }
  function homePosterAlternates(img) {
    const raw = img.dataset.posterAlternates;
    if (!raw || raw.length > 11000) return [];
    try {
      const candidates = JSON.parse(raw);
      return Array.isArray(candidates) ? candidates.slice(0, 5).map(normalizeHomePosterUrl).filter(Boolean) : [];
    } catch { return []; }
  }
  const catalogPosterSelector = 'img[data-komi-catalog-poster],img[data-komi-release-poster]:not([data-komi-lazy-src])';
  const posterSelector = [
    'img[data-komi-poster]', '.komi-discovery-poster img', 'img.anime-poster',
    'img.komi-home-release-poster', 'img.komi-calendar-poster',
    '.komi-journey-resume-art img', '.komi-recent-card img', 'img.crunchy-hero-poster'
  ].join(',');

  // PosterImage is shared by SSR cards and dynamically rendered posters.
  // Source selection and retries stay with each image's existing loader.
  function PosterImage(img) {
    const src = img.getAttribute('src');
    const deferred = img.hasAttribute('data-komi-lazy-src') || (!src && !!img.dataset.komiPosterSrc);
    if (!src && !deferred) img.src = catalogPosterPlaceholder;
    const home = img.hasAttribute('data-komi-home-poster');
    const fallback = (!src || src === catalogPosterPlaceholder) && !deferred;
    const state = fallback ? 'fallback' :
      !deferred && img.complete && img.naturalWidth > 0 && (!home || img.currentSrc === img.src) ? 'ready' : 'loading';
    if (img.dataset.komiPosterState !== state) img.dataset.komiPosterState = state;
    // The monogram is drawn by CSS; do not put explanatory text in the
    // visible copy or overwrite meaningful decorative/alternative content.
    if (img.alt === unavailablePosterLabel) img.alt = '';
    const label = img.getAttribute('aria-label');
    if (fallback && !img.alt) {
      if (label !== unavailablePosterLabel) img.setAttribute('aria-label', unavailablePosterLabel);
    } else if (label === unavailablePosterLabel) img.removeAttribute('aria-label');
  }

  function mountPosterImages(document) {
    function sync(img) {
      if (img.localName !== 'img' || !img.isConnected || !img.matches(posterSelector) || catalogPosterStates.get(img)?.cancelled) return;
      const src = img.getAttribute('src');
      if (src && src !== catalogPosterPlaceholder && img.complete && img.naturalWidth === 0 &&
          !img.hasAttribute('data-komi-lazy-src') && !img.hasAttribute('data-komi-home-poster') &&
          !img.matches(catalogPosterSelector) && !catalogPosterStates.has(img)) {
        img.src = catalogPosterPlaceholder;
      }
      PosterImage(img);
    }
    document.addEventListener('load', event => {
      sync(event.target);
      if (winterPosterRaces.size && event.target.matches?.(winterActiveHero)) wakeWinterHedges();
    }, true);
    root.addEventListener('load', wakeWinterHedges, {once:true});
    document.addEventListener('error', event => {
      if (event.target.matches?.(posterSelector)) queueMicrotask(() => sync(event.target));
    }, true);
    new root.MutationObserver(records => {
      if (winterPosterRaces.size && records.some(record=>record.removedNodes.length)) {
        for (const [img,race] of winterPosterRaces) if (!img.isConnected) race.cancel();
      }
      // Hydration can both insert a rail and update image attributes within
      // it in the same batch. Scan each connected subtree and sync each
      // candidate once, using the final DOM rather than intermediate states.
      const added = new Set();
      const candidates = new Set();
      for (const record of records) {
        if (record.type === 'attributes') {
          if (record.target.localName === 'img') candidates.add(record.target);
        } else {
          for (const node of record.addedNodes) {
            if (node.nodeType === 1 && node.isConnected) added.add(node);
          }
        }
      }
      for (const node of added) {
        let ancestor = node.parentElement;
        while (ancestor && !added.has(ancestor)) ancestor = ancestor.parentElement;
        if (ancestor) continue;
        if (node.localName === 'img') candidates.add(node);
        else if (node.firstElementChild) node.querySelectorAll('img').forEach(img => candidates.add(img));
      }
      for (const candidate of candidates) sync(candidate);
    }).observe(document.body, {subtree:true, childList:true, attributes:true,
      attributeFilter:['src', 'data-komi-lazy-src']});
    document.addEventListener('visibilitychange', () => {
      for (const race of winterPosterRaces.values()) race.setVisible(document.visibilityState !== 'hidden');
    });
    root.addEventListener('pagehide', event => {
      winterPageFrozen=event.persisted;
      for (const race of winterPosterRaces.values()) {
        if (event.persisted) race.suspend();
        else race.cancel();
      }
    });
    root.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      winterPageFrozen=false;
      for (const race of winterPosterRaces.values()) race.resume();
    });
    document.body.querySelectorAll('img').forEach(sync);
  }
  const winterPosterRaces = new Map();
  const winterPosterBackups = new Set();
  const winterActiveHero = '#heroSlider .hero-slide.active .komi-hub-hero-art';
  const winterPosterHedgeMs = 2600;
  const winterHeroWaitMs = 4300;
  const winterBackupMax = 3;
  let winterPosterObserver;
  let winterPageFrozen = false;
  let winterPosterSequence = 0;
  function wakeWinterHedges() {
    for (const race of winterPosterRaces.values()) race.setVisible(root.document.visibilityState !== 'hidden');
  }
  function observeWinterPoster(img) {
    if (!root.IntersectionObserver) {
      if (winterPosterRaces.size===1) root.addEventListener('scroll', wakeWinterHedges, {passive:true,capture:true});
      return;
    }
    winterPosterObserver ||= new root.IntersectionObserver(entries=>{
      for (const entry of entries) winterPosterRaces.get(entry.target)?.setViewport(entry.isIntersecting && entry.intersectionRatio > 0);
    }, {threshold:[0,.01]});
    winterPosterObserver.observe(img);
  }
  function hasVisibleWinterPixels(img) {
    const rail = img.closest('#winter-picks-rail');
    if (!rail) return false;
    const a = img.getBoundingClientRect();
    const b = rail.getBoundingClientRect();
    return Math.min(a.right,b.right,root.document.documentElement.clientWidth)>Math.max(a.left,b.left,0) &&
      Math.min(a.bottom,b.bottom,root.document.documentElement.clientHeight)>Math.max(a.top,b.top,0);
  }
  function winterHeroReady() {
    if (root.document.readyState==='complete') return true;
    const hero = root.document.querySelector(winterActiveHero);
    return hero?.complete && hero.naturalWidth>0 && hero.currentSrc===hero.src;
  }
  const catalogPosterStates = new WeakMap();
  const catalogPosterHedgeMs = 1500;
  const catalogPosterDeadlineMs = 8500;
  const winterPosterQuietMs = 4800;
  // Under contention, let a stalled origin keep its slot briefly, not
  // until every cover sharing the same deadline has already fallen back.
  const catalogPosterSlotLeaseMs = 3800;
  let catalogPosterObserver;
  const catalogPosterObserved = new Set();
  const catalogPosterBackups = new Map();

  const warmPosters = new Map();
  const warmLimit = 8;
  const warmParallel = 2;
  let warmIntent;
  let warmObserver;
  function canWarmPosters() {
    const connection = root.navigator?.connection;
    return root.document?.visibilityState !== 'hidden' &&
      !connection?.saveData && !['slow-2g','2g','3g'].includes(connection?.effectiveType);
  }
  function posterWarmKey(id,url) { return String(id)+'|'+url; }
  function pumpWarmPosters() {
    if (!warmIntent?.anchor.isConnected || !warmIntent.near || !canWarmPosters()) return;
    let active = [...warmPosters.values()].filter(item=>item.pending).length;
    while (active<warmParallel && warmIntent.jobs.length) {
      const {id, url} = warmIntent.jobs.shift();
      const key = posterWarmKey(id,url);
      if (warmPosters.has(key)) continue;
      while (warmPosters.size>=warmLimit) {
        const oldestReady=[...warmPosters].find(([,item])=>!item.pending)?.[0];
        if (!oldestReady) break;
        warmPosters.delete(oldestReady);
      }
      if (warmPosters.size>=warmLimit) break;
      const img = new root.Image();
      let timer;
      const item = {img,pending:true,stop};
      function stop(remove, schedule = true) {
        if (!item.pending) return;
        item.pending=false;
        clearTimeout(timer);
        img.removeEventListener('load',loaded);
        img.removeEventListener('error',failed);
        if (remove) {
          if (warmPosters.get(key)===item) warmPosters.delete(key);
          img.removeAttribute('src');
        }
        if (schedule) pumpWarmPosters();
      }
      function loaded() { stop(!img.naturalWidth); }
      function failed() { stop(true); }
      warmPosters.set(key,item);
      img.fetchPriority='low';
      img.referrerPolicy='no-referrer';
      img.decoding='async';
      img.addEventListener('load',loaded);
      img.addEventListener('error',failed);
      timer=setTimeout(failed,4500);
      img.src=url;
      active++;
    }
  }
  function warmCatalogNext(anchor, candidates) {
    if (warmIntent?.anchor && warmIntent.anchor!==anchor) warmObserver?.unobserve(warmIntent.anchor);
    const sameAnchor = !!warmIntent && warmIntent.anchor===anchor;
    const jobs = (candidates||[]).slice(0,6).flatMap(({id,source})=>{
      const url = cachedPosterUrl(source?.direct || '');
      return /^[1-9][0-9]{0,14}$/.test(String(id)) &&
        url !== source?.direct && url === source?.preferred ? [{id,url}] : [];
    });
    const jobsKey = jobs.map(({id,url})=>posterWarmKey(id,url)).join('\n');
    const samePlan = sameAnchor && warmIntent.key===jobsKey;
    if (samePlan) return;
    const near = sameAnchor && warmIntent.near;
    for (const [key,item] of warmPosters) {
      if(item.pending && !jobs.some(job=>posterWarmKey(job.id,job.url)===key)) item.stop(true,false);
    }
    warmIntent=anchor&&jobs.length ? {anchor,jobs,key:jobsKey,near} : null;
    if (!warmIntent || !root.IntersectionObserver || !canWarmPosters()) {
      if (anchor) warmObserver?.unobserve(anchor);
      return;
    }
    warmObserver ||= new root.IntersectionObserver(entries=>{
      for(const entry of entries) {
        if (entry.target!==warmIntent?.anchor) continue;
        warmIntent.near=entry.isIntersecting;
        if (entry.isIntersecting) pumpWarmPosters();
      }
    },{rootMargin:'600px'});
    warmObserver.observe(anchor);
    pumpWarmPosters();
  }
  function reuseWarmedPoster(img) {
    const id=img.closest('[data-komi-anime-id]')?.dataset.komiAnimeId;
    const key=posterWarmKey(id,catalogPosterSource(img));
    const item=warmPosters.get(key);
    if (!item) return img;
    warmPosters.delete(key);
    item.stop(false,false);
    const warmed=item.img;
    warmed.removeAttribute('fetchpriority');
    for(const attr of img.attributes) if(attr.name!=='src') warmed.setAttribute(attr.name,attr.value);
    img.replaceWith(warmed);
    pumpWarmPosters();
    return warmed;
  }

  function catalogPosterSource(img) {
    return catalogPosterStates.get(img)?.preferred || img.dataset.komiPosterSrc ||
      img.dataset.komiLazySrc || img.getAttribute('src');
  }

  // A visible poster keeps the shared resized cache as its first chance.
  // If it stalls, race only the same title's known origin, never another title
  // or our metered /api/poster proxy. Keep a good CDN response in contention.
  function activateCatalogPoster(img, {quietMs = 0} = {}) {
    if (!img.isConnected) return;
    const previous = catalogPosterStates.get(img);
    // Only an explicitly resumed winter image can restart a cancelled race.
    if (previous) {
      if (!quietMs || !previous.cancelled) return;
      catalogPosterStates.delete(img);
    }
    const preferred = catalogPosterSource(img) || catalogPosterPlaceholder;
    if (!img.hasAttribute('src')) img.src = preferred;
    const state = {preferred};
    catalogPosterStates.set(img, state);
    // The previous placeholder may still have a decoded width just after src changes.
    const primaryReady = () => img.naturalWidth > 0 && img.currentSrc === img.src;
    if (preferred === catalogPosterPlaceholder || primaryReady()) return;

    const home = img.hasAttribute('data-komi-home-poster');
    const sameOriginUrls = [...new Set([img.dataset.posterDirect, img.dataset.posterOriginal]
      .map(validatePosterSource).filter(url => url && url !== preferred))];
    const alternateUrls = [...new Set([...sameOriginUrls, ...homePosterAlternates(img)])]
      .filter(url => url !== preferred);
    const pending = new Map();
    let done = false;
    let deadline;
    let quietTimer;
    let hedge;
    let initialFailed = false;
    let next = 0;
    const homeOpenedAt = home ? Date.now() : 0;
    let inWinterViewport = !root.IntersectionObserver;
    let winterFrozen = Boolean(quietMs && winterPageFrozen);
    let winterStarted = quietMs ? root.performance.now() : 0;
    const stagger = quietMs ? (winterPosterSequence++ % 3)*110 : 0;
    let winterHedgeAt = winterStarted+winterPosterHedgeMs+stagger;
    function armDeadline() {
      clearTimeout(deadline);
      deadline = setTimeout(() => finish(primaryReady() ? img : null), catalogPosterDeadlineMs);
    }
    function armQuietTimer() {
      clearTimeout(quietTimer);
      if (!img.hasAttribute('data-komi-poster-quiet')) quietTimer = setTimeout(() => {
        if (img.isConnected) img.setAttribute('data-komi-poster-quiet', '');
      }, quietMs);
    }
    function finish(winner, cancelPrimary = false) {
      if (done) return;
      done = true;
      clearTimeout(deadline);
      clearTimeout(quietTimer);
      clearTimeout(hedge);
      if (quietMs) {
        winterPosterRaces.delete(img);
        winterPosterObserver?.unobserve(img);
        if (!root.IntersectionObserver && !winterPosterRaces.size) root.removeEventListener('scroll', wakeWinterHedges, true);
      }
      img.removeAttribute('data-komi-poster-quiet');
      img.removeEventListener('load', loaded);
      img.removeEventListener('error', failed);
      for (const [attempt, cleanup] of pending) {
        cleanup();
        if (attempt !== winner) attempt.removeAttribute('src');
      }
      pending.clear();
      if (cancelPrimary) {
        state.cancelled = true;
        img.removeAttribute('src');
        return;
      }
      if (!img.isConnected || winner === img) return;
      if (!winner) {
        img.src = catalogPosterPlaceholder;
        return;
      }
      // The backup already decoded. Move that very element into its card so
      // an uncached source isn't requested again and never flashes blank.
      for (const attr of img.attributes) {
        if (attr.name !== 'src') winner.setAttribute(attr.name, attr.value);
      }
      catalogPosterStates.set(winner, state);
      img.replaceWith(winner);
      img.removeAttribute('src');
    }
    function startBackup() {
      clearTimeout(hedge);
      if (done || !img.isConnected) return finish(null, Boolean(quietMs));
      if (primaryReady()) return finish(img);
      if (winterFrozen) return;
      const url = alternateUrls[next];
      if (!url) {
        if (initialFailed && pending.size===0) finish();
        return;
      }
      // Keep the existing rendition/origin hedge, but only one fallback
      // provider at a time. Do not ask a different provider until we have a
      // real error or the primary appears stalled; the hard deadline stays.
      if (home && next >= sameOriginUrls.length) {
        if (pending.size) return;
        const wait = catalogPosterSlotLeaseMs - (Date.now() - homeOpenedAt);
        if (!initialFailed && wait > 0) {
          hedge = setTimeout(startBackup, wait);
          return;
        }
      }
      if (quietMs) {
        if (root.document.visibilityState==='hidden' || !inWinterViewport || !hasVisibleWinterPixels(img)) return;
        const now = root.performance.now();
        const canTryAt = now<winterHedgeAt ? winterHedgeAt :
          now<winterStarted+winterHeroWaitMs && !winterHeroReady() ? winterStarted+winterHeroWaitMs : 0;
        if (canTryAt) {
          hedge = setTimeout(startBackup, canTryAt-now);
          return;
        }
        if (winterPosterBackups.size>=winterBackupMax) {
          hedge = setTimeout(startBackup, 240);
          return;
        }
      }
      // Bound the extra parallel requests even on a wide grid. A filter/route
      // change shouldn't leave its abandoned cards holding these slots.
      for (const owner of catalogPosterBackups.values()) {
        if (!owner.img.isConnected) owner.cancel();
      }
      if (catalogPosterBackups.size>=4) {
        const oldest = catalogPosterBackups.values().next().value;
        if (Date.now() - oldest.started >= catalogPosterSlotLeaseMs) oldest.expire();
        if (catalogPosterBackups.size>=4) {
          hedge = setTimeout(startBackup, 300);
          return;
        }
      }
      next++;
      const attempt = new root.Image();
      if (quietMs || img.fetchPriority === 'low') attempt.fetchPriority = 'low';
      attempt.referrerPolicy = img.referrerPolicy;
      attempt.decoding = quietMs ? 'async' : img.decoding;
      const onLoad = () => finish(attempt);
      const onError = () => {
        pending.get(attempt)?.();
        pending.delete(attempt);
        startBackup();
      };
      const cleanup = () => {
        catalogPosterBackups.delete(attempt);
        if (quietMs) winterPosterBackups.delete(attempt);
        attempt.removeEventListener('load', onLoad);
        attempt.removeEventListener('error', onError);
      };
      catalogPosterBackups.set(attempt, {
        img, started:Date.now(), cancel:()=>finish(null, Boolean(quietMs && !img.isConnected)),
        expire:()=>{
          cleanup();
          pending.delete(attempt);
          attempt.removeAttribute('src');
          if (initialFailed && pending.size===0) {
            if (next>=alternateUrls.length) finish();
            else if (home) hedge = setTimeout(startBackup, 0);
          }
        }
      });
      pending.set(attempt, cleanup);
      if (quietMs) winterPosterBackups.add(attempt);
      attempt.addEventListener('load', onLoad);
      attempt.addEventListener('error', onError);
      attempt.src = url;
      if (next < alternateUrls.length) hedge = setTimeout(startBackup, catalogPosterHedgeMs);
    }
    function loaded() { if (primaryReady()) finish(img); }
    function failed() {
      initialFailed = true;
      if (pending.size===0) startBackup();
    }
    function setVisible(visible) {
      clearTimeout(hedge);
      // A hidden tab needn't start a second request. The primary already
      // underway may still finish; foregrounding can resume the bounded race.
      if (done || winterFrozen || !visible || pending.size || next>=alternateUrls.length) return;
      if (quietMs) {
        if (inWinterViewport) hedge = setTimeout(startBackup, Math.max(0,winterHedgeAt-root.performance.now()));
      } else if (initialFailed) startBackup();
      else hedge = setTimeout(startBackup, catalogPosterHedgeMs);
    }
    img.addEventListener('load', loaded);
    img.addEventListener('error', failed);
    if (quietMs) {
      winterPosterRaces.set(img, {
        cancel:()=>finish(null,true), setVisible,
        suspend:()=>{
          winterFrozen=true;
          clearTimeout(deadline);
          clearTimeout(quietTimer);
          clearTimeout(hedge);
        },
        resume:()=>{
          if(done || !winterFrozen)return;
          winterFrozen=false;
          if(!img.isConnected)return finish(null,true);
          if(primaryReady())return finish(img);
          // Time spent frozen must not consume the fallback window.
          winterStarted=root.performance.now();
          winterHedgeAt=winterStarted+winterPosterHedgeMs+stagger;
          inWinterViewport=hasVisibleWinterPixels(img);
          armQuietTimer();
          armDeadline();
          setVisible(root.document.visibilityState!=='hidden');
        },
        setViewport:visible=>{
          inWinterViewport = visible;
          setVisible(root.document.visibilityState !== 'hidden');
        }
      });
      observeWinterPoster(img);
      if (!winterFrozen) armQuietTimer();
    }
    if (!winterFrozen) armDeadline();
    const failedBeforeBinding = img.complete && img.naturalWidth === 0;
    img.loading = 'eager';
    if (failedBeforeBinding) failed();
    else if (!quietMs || root.document.visibilityState !== 'hidden') setVisible(true);
  }

  function observeCatalogPosters(container) {
    if (!container?.querySelectorAll) return;
    for (const img of catalogPosterObserved) {
      if (img.isConnected) continue;
      catalogPosterObserver.unobserve(img);
      catalogPosterObserved.delete(img);
    }
    const images = container.querySelectorAll(catalogPosterSelector);
    if (!images.length) return;
    if (!root.IntersectionObserver) {
      for (const img of images) activateCatalogPoster(reuseWarmedPoster(img));
      return;
    }
    catalogPosterObserver ||= new root.IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting && entry.target.isConnected) continue;
        catalogPosterObserver.unobserve(entry.target);
        catalogPosterObserved.delete(entry.target);
        activateCatalogPoster(entry.target);
      }
    }, {rootMargin:'80px'});
    for (const current of images) {
      if (catalogPosterStates.has(current) || catalogPosterObserved.has(current)) continue;
      const img=reuseWarmedPoster(current);
      catalogPosterObserved.add(img);
      catalogPosterObserver.observe(img);
    }
  }

  function sameCatalogPosterSource(current, incoming) {
    const before = catalogPosterSource(current);
    const after = catalogPosterSource(incoming);
    if (before === after) return true;
    // The server preloads the lead AniList thumbnail through the first-party
    // cache. Hydration uses the same rendition directly: reuse the existing
    // image rather than fetching it again or discarding decoded artwork.
    return typeof after === 'string' &&
      after.startsWith('https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/') &&
      validatePosterSource(after) === after && before === posterApiUrl(after);
  }

  function retainCatalogPosters(oldGrid, newGrid) {
    if (!oldGrid || !newGrid) return;
    const cards = grid => [...grid.children].filter(card => card.hasAttribute('data-komi-anime-id'));
    const previous = new Map(cards(oldGrid).map(card =>
      [card.dataset.komiAnimeId, card.querySelector('.komi-discovery-poster img')]));
    for (const card of cards(newGrid)) {
      const current = previous.get(card.dataset.komiAnimeId);
      const incoming = card.querySelector('.komi-discovery-poster img');
      if (!current || !incoming || !sameCatalogPosterSource(current, incoming) ||
          current.dataset.posterDirect !== incoming.dataset.posterDirect ||
          current.dataset.posterOriginal !== incoming.dataset.posterOriginal ||
          current.dataset.posterAlternates !== incoming.dataset.posterAlternates) continue;
      // Preserve loaded/in-flight artwork but hydrate the current semantics.
      for (const attr of [...current.attributes]) {
        if (attr.name !== 'src' && !incoming.hasAttribute(attr.name) &&
            !['loading','fetchpriority'].includes(attr.name)) current.removeAttribute(attr.name);
      }
      for (const attr of incoming.attributes) {
        if (attr.name !== 'src' && current.getAttribute(attr.name) !== attr.value &&
            !(attr.name === 'loading' && current.loading === 'eager')) current.setAttribute(attr.name, attr.value);
      }
      incoming.replaceWith(current);
    }
  }

  function samePosterCard(card, next) {
    const img=card.querySelector('.komi-discovery-poster img');
    const newImg=next.querySelector('.komi-discovery-poster img');
    return card.dataset.komiAnimeId===next.dataset.komiAnimeId && img && newImg &&
      sameCatalogPosterSource(img, newImg) &&
      img.dataset.posterDirect===newImg.dataset.posterDirect &&
      img.dataset.posterOriginal===newImg.dataset.posterOriginal &&
      img.dataset.posterAlternates===newImg.dataset.posterAlternates;
  }

  function hydratePosterCard(card,next) {
    const watch=next.dataset.komiCardWatch;
    if (watch) card.dataset.komiCardWatch=watch;
    else delete card.dataset.komiCardWatch;
    const link=card.querySelector('a.komi-discovery-card');
    const label=next.querySelector('a.komi-discovery-card')?.getAttribute('aria-label');
    if (link && label && link.getAttribute('aria-label')!==label) link.setAttribute('aria-label',label);
    for (const selector of ['.komi-discovery-copy','.komi-discovery-rating']) {
      const before=card.querySelector(selector),after=next.querySelector(selector);
      if (before && !after) before.remove();
      else if (before && after && !before.isEqualNode(after)) before.replaceWith(after);
      else if (!before && after) card.querySelector('.komi-discovery-poster').append(after);
    }
  }

  function hydrateWinterPosters(rail, incoming) {
    const before=[...rail.children], after=[...incoming.children];
    if (!before.length || before.length!==after.length ||
        !before.every((card,index)=>samePosterCard(card,after[index]))) return false;
    // Keep both the image and its containing card connected to the original
    // rail. Detaching and reinserting even the same image can reissue its URL.
    before.forEach((card,index)=>hydratePosterCard(card,after[index]));
    return true;
  }

  function hydrateOrderedCatalog(oldGrid,newGrid) {
    if (!newGrid) return false;
    const oldCards=[...oldGrid.children];
    const newCards=[...newGrid.children];
    if (!oldCards.length || newCards.length<oldCards.length) return false;
    if (!oldCards.every((card,index)=>samePosterCard(card,newCards[index]))) return false;
    oldCards.forEach((card,index)=>hydratePosterCard(card,newCards[index]));
    oldGrid.id=newGrid.id;
    oldGrid.removeAttribute('data-komi-ordered-catalog');
    oldGrid.removeAttribute('aria-busy');
    oldGrid.append(...newCards.slice(oldCards.length));
    return true;
  }

  const api = { validatePosterSource, cachedPosterUrl, catalogPosterUrl, posterApiUrl,
    normalizeHomePosterUrl, homePosterSource };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.komiCachedPosterUrl = cachedPosterUrl;
    root.komiCatalogPosterUrl = catalogPosterUrl;
    root.komiValidatePosterSource = validatePosterSource;
    root.komiNormalizeHomePosterUrl = normalizeHomePosterUrl;
    root.komiHomePosterSource = homePosterSource;
    root.komiCatalogCardPosterSource = (anime, catalog = true) => homePosterSource(anime, {catalog});
    root.komiObserveCatalogPosters = observeCatalogPosters;
    root.komiActivateVisiblePoster = activateCatalogPoster;
    root.komiActivateWinterPoster = img => {
      // Let the shared race resolve failures instead of retrying the same
      // direct origin independently via the legacy card error dispatcher.
      img.removeAttribute('data-komi-onerror');
      // Calm the loading treatment first, but leave slow successful images
      // a chance to arrive before the same hard deadline used by the catalog.
      activateCatalogPoster(img, {quietMs: winterPosterQuietMs});
    };
    root.komiCancelWinterPosters = () => {
      for (const [img,race] of winterPosterRaces) {
        // If a deferred route is interrupted by Back, a still-mounted card
        // may be observed again. Never restart the detached old request.
        const preferred = catalogPosterSource(img);
        if (img.isConnected && preferred) img.dataset.komiLazySrc = preferred;
        race.cancel();
      }
    };
    root.komiWarmCatalogNext = warmCatalogNext;
    root.komiRetainCatalogPosters = retainCatalogPosters;
    root.komiHydrateWinterPosters = hydrateWinterPosters;
    root.komiHydrateOrderedCatalog = hydrateOrderedCatalog;
    // This deferred local helper runs before the third-party auth SDK. SSR
    // posters can recover even when that SDK delays application startup.
    if (root.document) {
      const observeFirstPaint = () => {
        mountPosterImages(root.document);
        observeCatalogPosters(root.document.getElementById('mainContainer'));
      };
      if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', observeFirstPaint, {once:true});
      else observeFirstPaint();
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : null);
