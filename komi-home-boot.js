/* Verified, wide episode stills for the editorial front page. The carousel currently contains only title slides. */
(function (root) {
  'use strict';
  const stills = Object.freeze({
    61316:'f7StpjhGI5xdIecti2jQkQY38ov',
    61469:'nVjUqzoZXDGXajjged1ZhUpj1jr',
    61967:'pn7ZN5POA455AqIVejsL4YiKxiS',
    60636:'pShnxXXD1CrHyLbbTu8nAaLczHP',
    59978:'a47oBhPll8SzPJaef1VzG0Yft91'
  });
  const order = ['61316','61469','61967','60636','59978'];
  function dayNumber(now) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv',year:'numeric',month:'numeric',day:'numeric'})
        .formatToParts(now);
      const fields = Object.fromEntries(parts.map(p=>[p.type,Number(p.value)]));
      return Math.floor(Date.UTC(fields.year,fields.month-1,fields.day)/86400000);
    } catch {return Math.floor(Number(now)/86400000);}
  }
  function lead(now = Date.now()) {
    const offset = dayNumber(now) - Math.floor(Date.UTC(2026,10,25)/86400000);
    return order[((offset % order.length) + order.length) % order.length];
  }
  const buildLeadWindow = null; // The production builder may fill the next few exact Kyiv day boundaries.
  const bootTime = Date.now();
  function startupLead() {
    if (buildLeadWindow?.stop > bootTime) {
      for (let i = buildLeadWindow.changes.length - 1; i >= 0; i--) {
        const [start,id] = buildLeadWindow.changes[i];
        if (start <= bootTime) return id;
      }
    }
    return lead(bootTime);
  }
  const first = startupLead(); // Fixed for the lifetime of this page.
  function artwork(id) {
    const key = stills[id];
    return Object.prototype.hasOwnProperty.call(stills,id) ? '/assets/hero/daily/' + id + '-' + key + 'v2.webp' : '';
  }
  function lineup(catalog, seed = []) {
    const live = new Map(catalog.filter(item=>order.includes(String(item?.id))).map(item=>[String(item.id),item]));
    const index = order.indexOf(first);
    return order.slice(index).concat(order.slice(0,index)).map(id=>{
      const baseline = seed.find(item=>String(item.id)===id);
      const item = live.get(id);
      if (!item) return baseline;
      const full = item.komiDetailsLoaded === true || item.komiFullDescription === true;
      const seedFull = baseline?.komiFullDescription === true;
      const liveDesc = full && (root.KomiDescription?.clean(item.desc) ?? String(item.desc ?? '').trim());
      const usable = liveDesc && !/^(?:аниме|anime)$/i.test(liveDesc);
      const desc = full && usable ? item.desc : seedFull ? baseline.desc : item.desc || baseline?.desc || '';
      return {...baseline,...item,desc,komiFullDescription:full || seedFull};
    }).filter(Boolean);
  }
  const loads = new WeakMap(), decoded = new WeakSet();
  function imageIsReal(image) {
    const src = image?.currentSrc || image?.getAttribute?.('src') || '';
    return Boolean(image?.complete && image.naturalWidth >= 2 && src && !/\/anime-artwork\.svg(?:[?#]|$)/i.test(src));
  }
  function prepare(slide) {
    const image = slide?.querySelector('.komi-hub-hero-art');
    if (!image) return Promise.resolve(false);
    if (decoded.has(image) && imageIsReal(image)) return Promise.resolve(true);
    if (loads.has(image)) return loads.get(image);
    const source = image.dataset.komiHeroDeferredSrc || image.getAttribute('src');
    if (!source || /\/anime-artwork\.svg(?:[?#]|$)/i.test(source)) return Promise.resolve(false);
    const request = new Promise(resolve=>{
      let finished = false;
      const finish = value=>{
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        image.removeEventListener('load', onLoad);
        image.removeEventListener('error', onError);
        resolve(value);
      };
      const onError = ()=>finish(false);
      const onLoad = ()=>{
        if (!imageIsReal(image)) return;
        Promise.resolve(typeof image.decode === 'function' ? image.decode() : null)
          .then(()=>{const ok=imageIsReal(image);if(ok)decoded.add(image);finish(ok);},onError);
      };
      const timer = setTimeout(onError,4200);
      image.addEventListener('load',onLoad);
      image.addEventListener('error',onError);
      image.loading = 'eager';
      image.fetchPriority = 'low';
      if (image.getAttribute('src') !== source || (image.complete && !image.naturalWidth)) image.src = source;
      onLoad();
    }).finally(()=>loads.delete(image));
    loads.set(image,request);
    return request;
  }
  root.KomiHeroDaily = {first,lead,artwork,lineup,prepare,imageIsReal};
  if (typeof module === 'object' && module.exports) module.exports = root.KomiHeroDaily;
})(globalThis);

/* Keep the crawlable SEO fallback in the document, but never flash it to JS visitors.
   CSP-safe external script in <head>; hydrated markup is switched on before paint. */
(() => {
  'use strict';
  if (typeof document === 'undefined') return;
  // The shared HTML contains home shelves. A direct entry elsewhere must
  // never paint or announce them while the main app is still downloading.
  const entryPath = location.pathname.replace(/\/$/, '');
  const entryRoute = /^(?:|\/index\.html)$/.test(entryPath) ? location.hash.toLowerCase().slice(1) : entryPath.slice(1);
  if (entryRoute === 'partners' || entryRoute === 'collection' || entryRoute === 'packs') {
    document.documentElement.dataset.komiInnerEntry = entryRoute;
  }

  if (location.pathname === '/profile' && !location.search && !location.hash) {
    try {
      // A stored Supabase session is only a presentation hint. The normal
      // auth restore still determines whether any owner UI can render.
      const hasSavedSession = Object.keys(window.localStorage).some(key => /^sb-[a-z0-9]+-auth-token$/i.test(key));
      document.documentElement.dataset.komiProfileEntry = hasSavedSession ? 'loading' : 'guest';
    } catch { /* Storage can be disabled. Let the normal route render. */ }
  }
  const isHomeEntry = () => /^\/(?:index\.html)?$/.test(location.pathname) &&
    (!location.hash || location.hash === '#home') &&
    !new URLSearchParams(location.search).has('anime');
  let fontLink = null;
  let fontsMayActivate = !isHomeEntry();
  let fontFramesScheduled = false;
  let fontDeadline = null;
  function activateFonts() {
    fontsMayActivate = true;
    if (fontDeadline !== null) { clearTimeout(fontDeadline); fontDeadline = null; }
    if (fontLink) fontLink.media = 'all';
  }
  function activateFontsAfterPaint() {
    if (fontsMayActivate || fontFramesScheduled) return;
    fontFramesScheduled = true;
    const frame = typeof window.requestAnimationFrame === 'function'
      ? callback => window.requestAnimationFrame(callback) : callback => setTimeout(callback,0);
    frame(() => frame(activateFonts));
  }
  // Use the same bounded deadline as the first image. A failed image or route
  // change releases fonts earlier; every page keeps the original font family.
  if (!fontsMayActivate) fontDeadline = setTimeout(activateFonts,4200);
  const fontsForRoute = () => { if (!isHomeEntry()) activateFonts(); };
  window.addEventListener('popstate',fontsForRoute);
  window.addEventListener('hashchange',fontsForRoute);
  let coldShopEntry = location.pathname === '/shop' || location.hash.toLowerCase() === '#shop';
  if (coldShopEntry) {
    window.komiRestoreShopDeferredStyles = () => {
      coldShopEntry = false;
      for (const link of document.querySelectorAll('link[data-komi-deferred-style="watch"],link[data-komi-deferred-style="profile"]')) {
        if (link.sheet) link.media = 'all';
      }
      delete window.komiRestoreShopDeferredStyles;
    };
  }
  const catalogStyles = [...(document.querySelectorAll?.('link[data-komi-catalog-href]') || [])];
  // The synchronous home boot runs before the parser reaches route links.
  {
    window.komiActivateRouteStyles = view => {
      const group = view === 'watch' ? ['watch','comment-design','display'] :
        view === 'shop' ? ['shop','living','cosmetics','editions','display','comment-design'] :
        view === 'profile' ? ['profile','living','cosmetics','editions','display','comment-design','collection'] :
        (view === 'collection' || view === 'packs') ? ['collection'] : [];
      for (const link of document.querySelectorAll?.('link[data-komi-route-style-href]') || []) {
        const owner = link.dataset.komiDeferredStyle || 'collection';
        if (!link.dataset.komiRouteStyleHref || !group.includes(owner)) continue;
        link.href = link.dataset.komiRouteStyleHref;
        delete link.dataset.komiRouteStyleHref;
      }
    };
  }
  const canonicalWatch = document.querySelector('meta[name="komi-watch-entry-id"]')?.content;
  let watchModulesReady;
  window.komiWaitForHomeWatchModules = () => {
    if (watchModulesReady) return watchModulesReady;
    const tags = [...document.querySelectorAll('script[data-komi-watch-module]')];
    if (!tags.length) return null;
    // Download in parallel, execute in source order: each adapter wraps
    // the previous mount. On a network error the base player still works.
    return watchModulesReady = Promise.all(tags.map(tag => new Promise(resolve => {
      const script = document.createElement('script');
      script.async = false;
      const done = () => { tag.remove(); resolve(); };
      script.addEventListener('load',done,{once:true});
      script.addEventListener('error',done,{once:true});
      script.src = tag.dataset.src;
      tag.after(script);
    }))).then(() => { watchModulesReady = null; });
  };
  const routeModuleTags = () => [...(document.querySelectorAll?.('script[data-komi-catalog-module]') || [])];
  // Unlike the catalog's deferred boot, the watch cover starts before
  // the parser reaches the placeholders at the end of the document.
  {
    const pendingModules = new Map();
    const waitingViews = new Set();
    window.komiWaitForCatalogModules = (view, ready) => {
      if (!['shop','collection','profile'].includes(view)) return false;
      const required = routeModuleTags().filter(tag => tag.isConnected &&
        (view === 'shop' || tag.dataset.komiCatalogModule === 'komi-collection'));
      if (!required.length) return false;
      if (waitingViews.has(view)) return true;
      waitingViews.add(view);
      const loads = required.map(tag => {
        if (!pendingModules.has(tag)) pendingModules.set(tag,new Promise(resolve => {
          const script = document.createElement('script');
          const done = () => { tag.remove(); pendingModules.delete(tag); resolve(); };
          script.addEventListener('load',done,{once:true});
          script.addEventListener('error',done,{once:true});
          script.src = tag.dataset.src;
          tag.after(script);
        }));
        return pendingModules.get(tag);
      });
      void Promise.all(loads).then(() => { waitingViews.delete(view); ready(); });
      return true;
    };
  }
  if (catalogStyles.length) {
    const inputEvents = ['pointerdown','keydown','popstate','hashchange'];
    let released = false;
    const loadCatalogStyles = () => {
      if (released) return;
      released = true;
      delete window.komiActivateCatalogExtensions;
      for (const event of inputEvents) window.removeEventListener(event,loadCatalogStyles,true);
      // Keep one complete cascade in force. Applying the base bundle before
      // its catalog overrides briefly changes the grid from two columns to three.
      const loads = catalogStyles.map(link => new Promise(resolve => {
        link.addEventListener('load',resolve,{once:true});
        link.addEventListener('error',resolve,{once:true});
        link.href = link.dataset.komiCatalogHref;
      }));
      void Promise.all(loads).then(() => {
        for (const link of catalogStyles) {
          delete link.dataset.komiCatalogHref;
          link.media = 'all';
        }
      });
    };
    window.komiActivateCatalogExtensions = loadCatalogStyles;
    for (const event of inputEvents) window.addEventListener(event,loadCatalogStyles,{capture:true,once:true});
    // These deferred scripts run after the blocking catalog stylesheet.
    if (!document.getElementById('komiCatalogFirstPaintStyle')?.sheet) loadCatalogStyles();
  }
  // The generated first-paint sheet already covers the public storefront.
  // Preload the full bundle in its original slot, but don't apply and recalculate
  // the entire page twice before the visitor opens an interactive surface.
  let holdHomeBase = isHomeEntry() && !new URLSearchParams(location.search).has('watch-party') &&
    !new URLSearchParams(location.search).has('panel');
  // These sheets style profile/shop surfaces, not the storefront. Keep
  // their bytes warm but out of the first cascade until the same intent that
  // releases the full base sheet. Motion and public card CSS stay live.
  const homeDeferredGroups = ['shop','cosmetics','editions','profile','display','comment-design','watch'];
  const homeBaseEvents = ['pointerdown', 'keydown', 'click', 'popstate', 'hashchange'];
  function applyBaseStyle(link) {
    link.media = 'all';
    if (link.sheet) document.querySelector('link[data-komi-first-paint]')?.remove();
  }
  function requestHomeBaseStyle() {
    const sheet = document.querySelector('link[data-komi-home-base-href]');
    if (!sheet) return;
    sheet.href = sheet.dataset.komiHomeBaseHref;
    delete sheet.dataset.komiHomeBaseHref;
  }
  function activateHomeBase() {
    if (!holdHomeBase) return;
    holdHomeBase = false;
    for (const event of homeBaseEvents) window.removeEventListener(event, activateHomeBase, true);
    delete window.komiActivateHomeBaseStyles;
    requestHomeBaseStyle();
    const link = document.querySelector('link[data-komi-deferred-style="base"]');
    if (link && !link.dataset.komiCatalogHref) applyBaseStyle(link);
    for (const group of homeDeferredGroups) {
      const sheet = document.querySelector('link[data-komi-deferred-style="' + group + '"]');
      if (sheet?.sheet && !sheet.dataset.komiCatalogHref && !sheet.dataset.komiRouteStyleHref)
        sheet.media = 'all';
    }
  }
  // Older entry HTML or direct hash routes retain their original behavior.
  // For daily SSR, don't download and parse the full route cascade before
  // the critical sheet has painted the Hero. Immediate input still wins.
  if (!holdHomeBase) document.addEventListener('DOMContentLoaded',requestHomeBaseStyle,{once:true});
  if (holdHomeBase) {
    window.komiActivateHomeBaseStyles = activateHomeBase;
    for (const event of homeBaseEvents) window.addEventListener(event, activateHomeBase, {capture:true, passive:true});
    // Shared cosmetics can also appear in a home popover. Restore those
    // URLs on real input, without warming the shop on every landing visit.
    const inputEvents = ['pointerdown','keydown'];
    const warmCosmetics = () => {
      for (const event of inputEvents) window.removeEventListener(event,warmCosmetics,true);
      for (const sheet of document.querySelectorAll('link[data-komi-route-style-href]')) {
        if (!['living','cosmetics','editions'].includes(sheet.dataset.komiDeferredStyle)) continue;
        sheet.href = sheet.dataset.komiRouteStyleHref;
        delete sheet.dataset.komiRouteStyleHref;
      }
    };
    for (const event of inputEvents) window.addEventListener(event,warmCosmetics,{capture:true,passive:true});
  }
  // Start font CSS without making the first screen depend on a remote stylesheet.
  document.addEventListener('load', event => {
    if (event.target?.id === 'komi-font-css') {
      fontLink = event.target;
      if (fontsMayActivate) fontLink.media = 'all';
      return;
    }
    if (event.target?.matches?.('link[data-komi-deferred-style]')) {
      if (event.target.dataset.komiCatalogHref) return;
      const owner = event.target.dataset?.komiDeferredStyle;
      if (coldShopEntry && (owner === 'watch' || owner === 'profile')) return;
      if (owner === 'base') {
        if (!holdHomeBase) applyBaseStyle(event.target);
      } else if (!holdHomeBase || !homeDeferredGroups.includes(owner)) event.target.media = 'all';
    }
  }, true);
  // Shop-only rules stay nonblocking on the homepage; retain their original
  // cascade position and activate immediately when entering the shop.
  const ensureShopStyle=()=>{
    if (/^\/(?:catalog|schedule|shop|partners|profile|collection|packs)$/.test(location.pathname) || /^#(?:catalog|schedule|shop|partners|profile|collection|packs)$/.test(location.hash.toLowerCase())) {
      const base=document.querySelector('link[data-komi-deferred-style="base"]');
      if (base && !base.dataset.komiCatalogHref) base.media='all';
    }
    if (location.pathname==='/shop'||location.hash.toLowerCase()==='#shop') {
      const link=document.querySelector('link[data-komi-deferred-style="shop"]');
      if (link) link.media='all';
    }
    if (location.pathname==='/profile'||location.hash.toLowerCase()==='#profile') {
      const link=document.querySelector('link[data-komi-deferred-style="profile"]');
      if (link) link.media='all';
    }
    if (/^\/(?:shop|profile)$/.test(location.pathname)||/^#(?:shop|profile)$/.test(location.hash.toLowerCase())) {
      for(const name of ['cosmetics','editions','display','comment-design']){
        const link=document.querySelector('link[data-komi-deferred-style="'+name+'"]');
        if(link)link.media='all';
      }
      const living=document.querySelector('link[data-komi-deferred-style="living"]');
      if(living) living.media='all';
    }
  };
  // Only direct inner entries need to promote print styles as the head
  // parser inserts them. On a storefront entry this observer did repeated
  // selector work for every head change but never applied a stylesheet.
  const entryNeedsStyles = /^\/(?:catalog|schedule|shop|partners|profile|collection|packs)$/.test(location.pathname) ||
    /^#(?:catalog|schedule|shop|partners|profile|collection|packs)$/.test(location.hash.toLowerCase());
  const styleObserver=entryNeedsStyles ? new MutationObserver(()=>{
    ensureShopStyle();
    if(document.querySelector('link[data-komi-deferred-style="shop"]')&&
       document.querySelector('link[data-komi-deferred-style="profile"]')&&
       document.querySelector('link[data-komi-deferred-style="cosmetics"]')&&
       document.querySelector('link[data-komi-deferred-style="living"]'))styleObserver.disconnect();
  }) : null;
  styleObserver?.observe(document.head,{childList:true});
  window.addEventListener('popstate',ensureShopStyle);
  window.addEventListener('hashchange',ensureShopStyle);
  document.addEventListener('DOMContentLoaded',()=>{
    ensureShopStyle();
    // A direct catalog response defers the bootstrap itself. Its noncritical
    // CSS may have finished before the capture listener could be installed.
    for (const link of document.querySelectorAll?.('link[data-komi-deferred-style="catalog"]') || []) {
      if (link.sheet && !link.dataset.komiCatalogHref) link.media = 'all';
    }
    styleObserver?.disconnect();
  },{once:true});
  const incomingAnime = canonicalWatch || new URLSearchParams(location.search).get('anime');
  const isWatchHandoff = canonicalWatch ? location.pathname === '/anime/' + canonicalWatch :
    /^\/(?:index\.html)?$/.test(location.pathname);
  if (isWatchHandoff && /^[1-9][0-9]{0,11}$/.test(incomingAnime || '')) {
    const html = document.documentElement;
    if (canonicalWatch) {
      // Parser-loaded print sheets can complete while deferred scripts are
      // loading. Remember failed links too, so a failed asset cannot deadlock.
      const completed = new WeakSet();
      const record = event => {
        if (event.target?.hasAttribute?.('data-komi-watch-css')) completed.add(event.target);
      };
      document.addEventListener('load',record,true);
      document.addEventListener('error',record,true);
      let stylesReady = null;
      window.komiWaitForDirectWatchCss = () => {
        if (stylesReady) return stylesReady;
        const links = [...document.querySelectorAll('link[data-komi-watch-css]')];
        if (!links.length) return null;
        stylesReady = Promise.all(links.map(link => {
          if (link.sheet || completed.has(link)) return null;
          return new Promise(resolve => {
            const finish = () => {
              link.removeEventListener('load',finish);
              link.removeEventListener('error',finish);
              resolve();
            };
            link.addEventListener('load',finish);
            link.addEventListener('error',finish);
          });
        })).then(() => {
          // Do not show a partly styled player: apply its full initial
          // cascade in one turn, in the same author order as the shared app.
          for (const link of links) link.media = 'all';
          document.removeEventListener('load',record,true);
          document.removeEventListener('error',record,true);
          delete window.komiWaitForDirectWatchCss;
        });
        return stylesReady;
      };
    }
    html.classList.add('komi-watch-entry');
    document.addEventListener('DOMContentLoaded', () => {
      if (html.classList.contains('komi-watch-entry'))
        document.getElementById('komiWatchEntry')?.removeAttribute('aria-hidden');
    }, {once:true});
    // If scripts or the title lookup fail, offer a real exit instead of exposing a flash of home.
    const watchEntryTimeout = setTimeout(() => {
      const pending = document.getElementById('komiWatchEntryStatus');
      if (html.classList.contains('komi-watch-entry') && pending)
        pending.textContent = 'Не удалось открыть просмотр. Обновите страницу или вернитесь в каталог.';
    }, 12000);
    const clearWatchEntry = () => {
      clearTimeout(watchEntryTimeout);
      html.classList.remove('komi-watch-entry');
      document.getElementById('komiWatchEntry')?.setAttribute('aria-hidden','true');
    };
    window.addEventListener('pagehide',clearWatchEntry);
    window.addEventListener('pageshow',event=>{ if(event.persisted) clearWatchEntry(); });
    return;
  }
  // The shop has its own first-paint shell; never start the homepage skeleton there.
  if (location.pathname==='/shop'||location.hash.toLowerCase()==='#shop') return;
  const sectionRoute = /^\/(catalog|schedule|partners|profile|collection|packs)$/.test(location.pathname) || /^#(catalog|schedule|partners|profile|collection|packs)$/.test(location.hash.toLowerCase());
  if (!sectionRoute && (!/^\/(?:index\.html)?$/.test(location.pathname) ||
      (location.hash && location.hash !== '#home') ||
      new URLSearchParams(location.search).has('anime'))) return;

  const html = document.documentElement;
  const daily = window.KomiHeroDaily;
  let firstImage = null;
  html.classList.add('komi-home-booting');
  if (!sectionRoute) {
    // A fixed real preview would show yesterday's title briefly. Keep the
    // neutral shell until the selected daily image has actually decoded.
    const src = daily?.artwork?.(daily.first) || document.querySelector('meta[name="komi-first-hero"]')?.content;
    const nativeBanner = /^https:\/\/s[34]\.anilist\.co\/file\/anilistcdn\/media\/anime\/banner\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp|avif)$/i;
    const bundledDaily = daily && src === daily.artwork(daily.first) &&
      /^\/assets\/hero\/daily\/[1-9]\d{0,11}-[A-Za-z0-9]+\.webp$/.test(src);
    const serverHint = document.querySelector('link[data-komi-hero-preload]');
    if (serverHint?.getAttribute('href') !== src && src && (src.startsWith('https://wsrv.nl/?url=') || nativeBanner.test(src) ||
        bundledDaily)) {
      const preload = document.createElement('link');
      preload.rel = 'preload'; preload.as = 'image'; preload.href = src;
      preload.fetchPriority = 'high'; preload.referrerPolicy = 'no-referrer';
      document.head.append(preload);
    }
    if (daily && src && typeof Image === 'function') {
      const image = new Image();
      image.decoding = 'async';
      image.loading = 'eager';
      image.fetchPriority = 'high';
      image.referrerPolicy = 'no-referrer';
      firstImage = {id:daily.first,src,image,ready:false,promise:null};
      firstImage.promise = new Promise(resolve => {
        let settled = false;
        const finish = ready => {
          if (settled) return;
          settled = true;
          clearTimeout(deadline);
          image.onload = image.onerror = null;
          firstImage.ready = ready;
          resolve(ready);
        };
        const deadline = setTimeout(() => finish(false), 4200);
        image.onload = () => {
          if (!daily.imageIsReal(image)) { finish(false); return; }
          Promise.resolve(typeof image.decode === 'function' ? image.decode() : null)
            .then(() => finish(daily.imageIsReal(image)), () => finish(false));
        };
        image.onerror = () => finish(false);
        image.src = src;
      });
      daily.firstImage = firstImage;
    }
  }
  if (!firstImage) activateFonts();
  let observer = null;
  let timer = null;
  let done = false;

  function finish() {
    if (done) return;
    done = true;
    html.classList.remove('komi-home-booting','komi-home-boot-preview');
    if (observer) observer.disconnect();
    if (timer !== null) clearTimeout(timer);
    document.removeEventListener?.('readystatechange',paintDailyPreview);
    const warmBase = () => {
      if (typeof requestAnimationFrame === 'function')
        requestAnimationFrame(() => requestAnimationFrame(requestHomeBaseStyle));
      else setTimeout(requestHomeBaseStyle,0);
    };
    if (firstImage) void firstImage.promise.then(warmBase);
    else warmBase();
    if (isHomeEntry()) {
      if (firstImage) void firstImage.promise.then(ready=>{ if (ready && isHomeEntry()) activateFontsAfterPaint(); else activateFonts(); });
      else activateFontsAfterPaint();
    } else activateFonts();
  }

  function loadLowerPostersAfterHero(storefront) {
    if (!storefront || typeof IntersectionObserver !== 'function' || typeof requestAnimationFrame !== 'function') return;
    const pending = new Map();
    for (const image of storefront.querySelectorAll(
      ':is(#home-recommendations,#home-current-year,#komiHomeUpcoming) img[loading="lazy"][src]:not([srcset])'
    )) {
      const url = image.getAttribute('src');
      if (image.complete || !/^https:\/\//i.test(url)) continue;
      image.setAttribute('src', '/anime-artwork.svg');
      pending.set(image,url);
    }
    if (!pending.size) return;
    let guard;
    const restore = image => {
      const url = pending.get(image);
      pending.delete(image);
      observer.unobserve(image);
      if (image.isConnected && image.getAttribute('src') === '/anime-artwork.svg') image.setAttribute('src',url);
      if (!pending.size) { observer.disconnect(); clearTimeout(guard); }
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries)
        if (pending.has(entry.target) && (entry.isIntersecting || !entry.target.isConnected)) restore(entry.target);
    }, {rootMargin:'240px 160px'});
    // Keep the first rail immediate; check deeper rails after the Hero frame.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      for (const image of pending.keys()) observer.observe(image);
    }));
    // Never leave the static card without its source if the page's layout stalls.
    guard=setTimeout(() => {
      for (const image of pending.keys()) restore(image);
    },10000);
  }

  function paintDailyPreview() {
    // Interactive is reached once HTML is parsed, before deferred application
    // scripts finish. Never change a main element the parser is still filling.
    if (done || !firstImage?.src || document.readyState === 'loading') return;
    const main = document.getElementById('mainContainer');
    if (!main || main.querySelector('.komi-home-discovery')) return;
    const template = main.querySelector('template.komi-boot-real-hero');
    // The template belongs to this initial document only. Adopt it once
    // rather than cloning five complete slides before the first frame.
    const hero = template?.content?.firstElementChild;
    const wrapper = hero?.querySelector('.hero-slides-wrapper');
    if (!wrapper) return;
    const slides = [...wrapper.querySelectorAll('.hero-slide[data-komi-anime-id]')];
    const lineup = daily.lineup(slides.map(slide => ({id:slide.dataset.komiAnimeId,slide})));
    if (lineup.length !== 5 || lineup[0].id !== firstImage.id) return;
    const entries = lineup.map(({id,slide}) => {
      const image = slide.querySelector('.komi-hub-hero-art');
      const link = slide.querySelector('.komi-hub-play') || slide.querySelector('.komi-hub-info');
      const href = link?.getAttribute('href'), route = '/anime/' + id;
      return {slide,image,valid:image && (href === route || href === route + '#player'),src:daily.artwork(id)};
    });
    // Validate before changing the actual template, not just a throw-away copy.
    if (entries.some(entry => !entry.valid)) return;
    for (const [index,{slide,image,src}] of entries.entries()) {
      const active = index === 0;
      slide.classList.toggle('active',active);
      slide.classList.remove('komi-hd-poster','komi-hd-softwide');
      slide.classList.add('komi-hd-wide');
      slide.setAttribute('aria-hidden',String(!active));
      slide.toggleAttribute('inert',!active);
      slide.dataset.komiHeroBanner = src;
      slide.dataset.komiDailyArt = 'true';
      if (active) {
        // Attach the SSR image without waiting for decode; the already
        // requested preload shares its URL. Hydration adopts this exact node.
        image.width = 1280;
        image.height = 720;
        image.loading = 'eager';
        image.fetchPriority = 'high';
        image.decoding = 'sync';
        if (image.getAttribute('src') !== src) image.src = src;
        firstImage.image = image;
        slide.classList.add('komi-art-ready');
      } else {
        image.src = '/anime-artwork.svg';
        image.loading = 'lazy';
        image.removeAttribute('fetchpriority');
        image.dataset.komiHeroDeferredSrc = src;
      }
    }
    wrapper.replaceChildren(...lineup.map(item => item.slide));
    for (const button of hero.querySelectorAll('button')) button.disabled = true;
    // Native title links work before the carousel controllers start.
    const storefront = main.querySelector(':scope > .komi-static-storefront');
    const home = storefront || document.createElement('div');
    home.className = 'komi-home-discovery komi-home-storefront';
    home.dataset.komiBootPreview = '';
    home.dataset.komiHomeOwner = '';
    const heading = document.createElement('h1');
    heading.className = 'komi-a11y-text';
    heading.textContent = 'KomiAnime — смотреть аниме онлайн';
    // Keep the existing public shelves and footer connected during handoff:
    // reparenting them invalidates their styles and can restart poster work.
    if (storefront) {
      const shelves = [
        '#komiHomeFilters','.komi-home-updated','#home-recommendations',
        '#home-current-year','#komiHomeUpcoming','.komi-home-browse-footer'
      ].join(',');
      for (const child of [...storefront.children]) {
        if (!child.matches(shelves)) child.remove();
      }
    } else {
      main.append(home);
      const footer = document.createElement('footer');
      footer.className = 'komi-home-browse-footer';
      const catalog = document.createElement('a');
      catalog.className = 'komi-home-catalog-link';
      catalog.setAttribute('href','/catalog');
      catalog.textContent = 'Весь каталог';
      footer.append(catalog);
      home.append(footer);
    }
    home.prepend(heading, hero);
    loadLowerPostersAfterHero(storefront);
    daily.preview = hero;
    for (const child of [...main.children]) if (child !== home) child.remove();
    finish();
  }

  function checkReady() {
    const main = document.getElementById('mainContainer');
    if (!main) return false;
    if (main.querySelector('.komi-home-discovery') ||
        (main.children.length > 0 &&
         !main.querySelector('.komi-seo-fallback') &&
         !main.querySelector('.komi-seo-card'))) {
      finish();
      return true;
    }
    return false;
  }

  function observe() {
    if (checkReady()) return;
    const main = document.getElementById('mainContainer');
    if (!main) { finish(); return; }
    observer = new MutationObserver(checkReady);
    observer.observe(main, {childList: true});
    checkReady();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', observe, {once:true});
  } else {
    observe();
  }
  if (firstImage) {
    document.addEventListener('readystatechange',paintDailyPreview);
    firstImage.promise.then(ready => {
      if (!done) paintDailyPreview();
      // The text stays readable and the native link remains usable if the
      // image fails. Avoid a broken image icon or reviving a previous route.
      if (!ready) activateFonts();
      if (!ready && isHomeEntry() && daily.preview && firstImage.image.getAttribute('src') === firstImage.src) {
        firstImage.image.src = '/anime-artwork.svg';
      }
    });
    paintDailyPreview();
  }
  function scheduleWinterAfterHero() {
    const marker=document.querySelector('template[data-komi-winter-after-hero]');
    const source=marker?.getAttribute('data-komi-winter-after-hero');
    if (!source || !/^\/komi-winter\.js(?:\?v=[\w.-]+)?$/.test(source)) return;
    const load=()=>{
      if (!marker.isConnected) return;
      marker.remove();
      const script=document.createElement('script');
      script.src=source;
      document.head.append(script);
    };
    const afterArtwork=()=>{
      // The decorative overlay must not compete with the first Hero frame.
      setTimeout(load,750);
      if (typeof requestAnimationFrame==='function')
        requestAnimationFrame(()=>requestAnimationFrame(load));
    };
    if (firstImage) void firstImage.promise.then(afterArtwork);
    else afterArtwork();
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',scheduleWinterAfterHero,{once:true});
  else if (document.readyState==='interactive') document.addEventListener('DOMContentLoaded',scheduleWinterAfterHero,{once:true});
  else scheduleWinterAfterHero();
  // If a script or network request fails, restore the navigable SEO fallback.
  // A slow or unavailable JS/CDN must not hide the real, navigable HTML for 20 seconds.
  timer = setTimeout(finish, 5000);
  window.addEventListener('hashchange', () => {
    if (location.hash && location.hash !== '#home') { activateFonts(); finish(); }
  });
})();
