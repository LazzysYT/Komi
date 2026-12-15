'use strict';
// A public HTML entry point for the existing catalog. Everyone receives the
// same shell and links; the normal app enhances it with search and filters.
const fs = require('node:fs');
const path = require('node:path');
const {CANONICAL, html, plainText, read, send} = require('./_seo');
const {homePosterSource, posterApiUrl} = require('../poster-cache-client');
const {posterEpisodeLabel, titleReleaseYear, titleTypeLabel, catalogFirstScreen, catalogListingWatchable, announcedRelease, episodeInventory, episodeCardLabel} = require('../player-core');

const TITLE = 'Каталог аниме — сериалы и фильмы | KomiAnime';
const DESCRIPTION = 'Каталог KomiAnime: аниме-сериалы, фильмы, OVA и ONA. Ищите по названию, выбирайте жанр и год, смотрите информацию о сериях и сохраняйте тайтлы в свой список.';
const URL = CANONICAL + '/catalog';
const EAGER_POSTER_WINDOW = 2;
const LEGACY_CARD_LIMIT = 48;
const NATIVE_MEDIUM_COVER = 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/';
let template;
let criticalCatalogCss;

function leadPoster(source) {
  // Reuse the page connection and shared poster cache for the one priority
  // thumbnail. The rest keep their existing direct or resize-CDN URLs.
  return source.startsWith(NATIVE_MEDIUM_COVER) ? posterApiUrl(source) : source;
}

function shell() {
  // Included explicitly in vercel.json. Read after the build has produced its
  // final first-paint stylesheet links; never maintain a second app document.
  if (!template) template = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  return template;
}

function metadata(source, indexable) {
  const robots = indexable ? 'index, follow, max-image-preview:large' : 'noindex, follow';
  let page = source
    .replaceAll('data-komi-route="home" aria-current="page"', 'data-komi-route="home"')
    .replaceAll('data-komi-route="catalog" aria-label=', 'data-komi-route="catalog" aria-current="page" aria-label=')
    .replace(/<title>[\s\S]*?<\/title>/i, '<title>' + html(TITLE) + '</title>')
    .replace(/<meta\s+name="description"[^>]*>/i, '<meta name="description" content="' + html(DESCRIPTION) + '">')
    .replace(/<link\s+rel="canonical"[^>]*>/i, '<link rel="canonical" href="' + URL + '">');
  for (const [property, value] of [['og:title', TITLE], ['og:description', DESCRIPTION], ['og:url', URL], ['og:site_name', 'KomiAnime']]) {
    page = page.replace(new RegExp('<meta\\s+property="' + property + '"[^>]*>', 'i'), '<meta property="' + property + '" content="' + html(value) + '">');
  }
  for (const [name, value] of [['twitter:title', TITLE], ['twitter:description', DESCRIPTION], ['robots', robots]]) {
    const tag = '<meta name="' + name + '" content="' + html(value) + '">';
    const pattern = new RegExp('<meta\\s+name="' + name + '"[^>]*>', 'i');
    page = pattern.test(page) ? page.replace(pattern, tag) : page.replace('</head>', tag + '\n</head>');
  }
  return page;
}

function isExternalPoster(source) {
  if (!source.startsWith('https://')) return false;
  const url = new globalThis.URL(source); // homePosterSource already normalized it.
  return url.origin !== CANONICAL && !url.username && !url.password;
}

function card(row, source, eager, high, interactive) {
  const original = source.original || source.direct || source.preferred;
  const data = row.data;
  const ukTitle = plainText(require('../komi-locale').media(data).title);
  const name = plainText(data.title || data.originalTitle || 'Без названия').slice(0, 180);
  const year = titleReleaseYear(data);
  const type = titleTypeLabel(data);
  const episodeText = posterEpisodeLabel(data,row.shikimori_id,type);
  const score = Number(data.shikiRating);
  const rating = Number.isFinite(score) && score > 0 && score <= 10 ? score.toFixed(1) : '';
  const preferred = source.preferred;
  const hasMediumCover = preferred.startsWith(NATIVE_MEDIUM_COVER) && preferred !== original;
  const image = !interactive ? (hasMediumCover ? original : preferred) : high ? leadPoster(preferred) : preferred;
  const deferred = interactive && !eager && isExternalPoster(image);
  const imageAttribute = deferred ? 'data-komi-poster-src' : 'src';
  const scriptlessCover = interactive && hasMediumCover ? original : deferred ? image : '';
  const watchReady = catalogListingWatchable(data,row.shikimori_id);
  const episodeCount = type === 'Фильм' ? '' : episodeCardLabel(episodeInventory(data,row.shikimori_id));
  const metadata = [year, type, !watchReady && announcedRelease(data,year) ? 'Анонс' : episodeCount].map(value=>String(value ?? '').trim()).filter(Boolean).join(' · ');
  return '<article class="komi-catalog-card' + (interactive ? ' komi-motion-card' : '') +
    ' komi-editorial-card komi-poster-card" data-komi-anime-id="' + row.shikimori_id + '"' +
    (interactive && watchReady ? ' data-komi-card-watch="link"' : '') +
    '><div class="komi-poster-card-body"><a class="komi-discovery-card komi-seo-card" href="/anime/' + row.shikimori_id +
    '" aria-label="' + html([name, metadata, rating ? 'Оценка ' + rating : ''].filter(Boolean).join(' · ')) + '">'
    + '<span class="komi-discovery-poster"><img ' + imageAttribute + '="' + html(image) + '"'
    + ' width="240" height="360" alt="" loading="' + (eager ? 'eager' : 'lazy') + '" decoding="async" referrerpolicy="no-referrer"'
    + (high ? ' fetchpriority="high"' : '')
    + (source.direct || image !== original ? ' data-poster-direct="' + html(source.direct || original) + '"' : '')
    + (source.original ? ' data-poster-original="' + html(source.original) + '"' : '')
    + (source.alternates.length ? ' data-poster-alternates="' + html(JSON.stringify(source.alternates)) + '"' : '')
    + (preferred === '/anime-artwork.svg' ? ' data-komi-poster-state="fallback"' : '') + ' data-komi-catalog-poster' + (scriptlessCover?' data-komi-scriptless-cover':'') + '>'
    + '<span class="komi-missing-cover" aria-hidden="true"' + (ukTitle?' data-komi-uk="'+html(ukTitle)+'"':'') + '>' + html(name) + '</span>'
    + (scriptlessCover ? '<noscript><img src="' + html(scriptlessCover) + '" width="240" height="360" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></noscript>' : '')
    + (episodeText ? '<span class="stream-episodes">'+html(episodeText)+'</span>' : '')
    + (rating ? '<span class="komi-discovery-rating" aria-hidden="true">★ ' + rating + '</span>' : '')
    + '</span><span class="komi-discovery-copy"><strong' + (ukTitle?' data-komi-uk="'+html(ukTitle)+'"':'') + '>' + html(name) + '</strong> <small>' + html(metadata) + '</small>'
    + (rating ? '<span class="komi-a11y-text">Оценка ' + rating + '</span>' : '') + '</span></a>' + (interactive ?
      '<div class="komi-poster-actions"><div class="komi-poster-overlay" data-komi-card-panel></div></div>' : '') + '</div></article>';
}

function catalogMarkup(rows, ordered, checkingDub) {
  // Keep the hint budget to the first two card slots on every device. Do not
  // spend it on local placeholders or reach below the initial window for art.
  let issuedHigh = false;
  const cards = rows.map((row, index) => {
    const source = homePosterSource(row.data, {catalog:true});
    const eager = index < EAGER_POSTER_WINDOW && isExternalPoster(source.preferred);
    const high = eager && !issuedHigh;
    if (high) issuedHigh = true;
    return card(row, source, eager, high, ordered);
  });
  // Use the same toolbar layout as the hydrated controls; the old v5
  // variants add padding and switch the toolbar to flex at tablet widths.
  const toolbar = '<section id="catalog" class="komi-hub-catalog-toolbar komi-catalog-v6" data-komi-ssr-catalog aria-labelledby="komiCatalogSeoTitle">'
    + '<div class="komi-journey-catalog-title"><h1 id="komiCatalogSeoTitle">Каталог аниме</h1></div>'
    + '<p class="komi-a11y-text">Аниме-сериалы, фильмы, OVA и ONA в KomiAnime. Откройте карточку, чтобы узнать о тайтле и доступных сериях.</p>'
    + '<div class="komi-catalog-search komi-catalog-boot-controls" aria-hidden="true"></div>'
    + '<div class="komi-catalog-boot-trigger komi-catalog-boot-controls" aria-hidden="true"></div>'
    + '<div class="komi-catalog-quick-chips komi-catalog-boot-controls" aria-hidden="true"></div>'
    + '<div class="komi-catalog-basic komi-catalog-boot-controls" aria-hidden="true">'
    + '<div class="form-group"></div>'.repeat(8) + '</div>';
  const status = '<div class="komi-catalog-status komi-catalog-boot-controls"><span class="komi-catalog-count" id="komiCatalogBootStatus" role="status">'
    + (checkingDub ? 'Проверяем озвучку…' : 'Загружаем каталог…') + '</span></div>';
  const fallbackGrid = '<div class="komi-catalog-card-grid"' + (ordered ? ' data-komi-ordered-catalog' : '')
    + ' aria-label="Аниме в каталоге">' + cards.join('') + '</div>';
  if (ordered) {
    const seed = JSON.stringify(rows).replace(/</g,'\\u003c');
    return toolbar + '</section>' + status + fallbackGrid +
      '<script type="application/json" id="komiCatalogBootRecords">'+seed+'</script>';
  }
  // Low-ID rows are crawlable/no-JS links, not the JS catalog's sorted results.
  // Native noscript avoids loading the wrong posters before the app can run.
  const skeleton = '<div id="komiCatalogBootGrid" class="komi-catalog-card-grid" aria-busy="true" aria-label="Загрузка каталога">'
    + '<div class="komi-catalog-skeleton-card" aria-hidden="true"></div>'.repeat(8) + '</div>';
  if (checkingDub) return toolbar + '<noscript><p>Проверяем озвучку… Для фильтра озвучки нужен JavaScript. <a href="/catalog">Открыть каталог без фильтра</a>.</p></noscript></section>' + status + skeleton;
  return toolbar + '</section>' + status + skeleton
    + '<noscript><p>Ниже — часть каталога. Включите JavaScript для поиска, фильтров и просмотра всей коллекции.</p>' + fallbackGrid + '</noscript>';
}

function catalogFirstPaintTag(href) {
  const link='<link rel="stylesheet" id="komiCatalogFirstPaintStyle" href="'+href+'">';
  if (criticalCatalogCss===undefined) {
    try {
      const css=fs.readFileSync(path.join(__dirname,'..','komi.catalog-first-paint.css'),'utf8');
      const refs=[...css.matchAll(/url\(\s*([^)]*?)\s*\)/gi)];
      const hasRelative=refs.some(([,value])=>! /^(?:\/|https:\/\/|data:|#)/i.test(value.replace(/^['"]|['"]$/g,'')));
      criticalCatalogCss=css && !hasRelative && !/<\/style|@(?:charset|import|namespace)\b/i.test(css) ? css : '';
    } catch { criticalCatalogCss=''; }
  }
  return criticalCatalogCss
    ? '<style id="komiCatalogFirstPaintStyle" data-komi-inline-css="komi.catalog-first-paint.css">'+criticalCatalogCss+'</style>'
    : link;
}

function render(rows, indexable, ordered, checkingDub = false, lead = '') {
  let page = metadata(shell(), indexable);
  // The catalog already contains its public first screen. Let it paint while
  // the shared home/shop bootstrap and interactive application are loading.
  // Catalog gives the SSR covers priority and defers all shared entry scripts.
  page = page.replace(/<link\b[^>]*\bdata-komi-startup-preload(?=[\s>])[^>]*>/g,'');
  page = page.replace(/<script src="(\/(?:komi-home-entry|komi-home-boot|premium-entry|shop-first-paint)\.js[^"]*)"\s*><\/script>/g,
    '<script defer src="$1"></script>');
  if (page.includes(' data-komi-first-paint>')) {
    page = page.replace(/<link rel="stylesheet" href="\/komi\.first-paint\.css(\?[^"]+)" data-komi-first-paint>/,
      (_tag,version)=>catalogFirstPaintTag('/komi.catalog-first-paint.css'+version+'&amp;layout=20261208-compact-cascade'));
    page = page.replace(/<link rel="stylesheet" href="\/(?!komi\.(?:production|catalog-first-paint)\.css)[\w.-]+\.css(?:\?[^"]+)?">/g,
      link => link.replace(' href=', ' data-komi-catalog-href=').replace('>', ' media="print" data-komi-deferred-style="catalog">') + '<noscript>' + link + '</noscript>');
    page = page.replace(/(<link rel="stylesheet") href=("[^"]+" media="print" data-komi-deferred-style="base">)/,
      '$1 data-komi-catalog-href=$2');
    page = page.replace(/(<link rel="stylesheet") href=("[^"]+" media="print" (?:data-komi-collection-style|data-komi-deferred-style="(?:shop|watch|profile|living|cosmetics|editions|display|comment-design)")>)/g,
      '$1 data-komi-route-style-href=$2');
    page = page.replace(/<script defer src="\.\/(komi-collection|komi-shop-v3)(\.js[^"\s]*)"><\/script>/g,
      '<script data-komi-catalog-module="$1" data-src="/$1$2"></script>');
  }
  if (lead) {
    // Discover both above-fold images before the inline critical stylesheet.
    // The lead alone uses the priority cache and a high scheduling hint.
    const covers = rows.slice(0,EAGER_POSTER_WINDOW)
      .map(row=>homePosterSource(row.data, {catalog:true}).preferred).filter(isExternalPoster);
    const preload = (url,priority) => '<link rel="preload" as="image" ' + (priority ? '' : 'media="(max-width: 767px)" ') + 'href="' + html(url) +
      '"' + (priority ? ' fetchpriority="high"' : '') + ' referrerpolicy="no-referrer">';
    const second = covers[1];
    page = page.replace('<head>', () => '<head>' + preload(lead,true) +
      (second && second!==lead ? preload(second,false) : ''));
  }
  const main = /(<main\s+id="mainContainer"[^>]*>)[\s\S]*?(<\/main>)/i;
  if (!main.test(page)) throw new Error('Catalog app shell is unavailable');
  page = page.replace(main, (_match, open, close) => open + catalogMarkup(rows, ordered, checkingDub) + close);
  page = page.replace('</head>',
    '<noscript><style>#komiCatalogBootGrid,.komi-catalog-boot-controls,img[data-komi-scriptless-cover]{display:none!important}</style></noscript>\n</head>');
  const schema = {
    '@context': 'https://schema.org', '@type': 'CollectionPage',
    '@id': URL + '#webpage', url: URL, name: TITLE, description: DESCRIPTION, inLanguage: 'ru',
    // The client can sort, filter and expand the visible cards. Describe the
    // collection itself without keeping a stale server-side ItemList in head.
    isPartOf: {'@type': 'WebSite', name: 'KomiAnime', url: CANONICAL + '/'}
  };
  if (indexable) page = page.replace('</head>', '<script id="komi-catalog-schema" type="application/ld+json">'
    + JSON.stringify(schema).replace(/</g, '\\u003c') + '</script>\n</head>');
  return page;
}

module.exports = async function catalogPage(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return send(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed');
  }
  // Query parameters are the interactive SPA's search and filter state. Do not
  // index unbounded combinations, and do not forward them into a database query.
  const hasQuery = Object.keys(req.query || {}).length > 0 || String(req.url || '').includes('?');
  const indexable = !hasQuery;
  if (!indexable) res.setHeader('X-Robots-Tag', 'noindex, follow');
  try {
    const dub=req.query?.audio??new globalThis.URL(req.url||'/catalog',CANONICAL).searchParams.get('audio');
    if(dub==='ru'||dub==='uk'){
      // Do not start irrelevant thumbnails before the browser loads the verified index.
      const page=render([],false,false,true);
      return require('./_locale').sendPage(req,res,200,'text/html; charset=utf-8',req.method==='HEAD'?'':page);
    }
    const requestedOrdered = indexable && process.env.KOMI_CATALOG_ORDERED_FIRST_SCREEN !== '0';
    const firstPage = async ordered => {
      const limit = ordered ? catalogFirstScreen.limit : LEGACY_CARD_LIMIT;
      return (await read(ordered ? 'komi_catalog_first_screen' : 'komi_catalog_cards', {
        select: 'shikimori_id,data',
        order: ordered ? catalogFirstScreen.order : 'shikimori_id.asc',
        limit
      })).filter(row => /^[1-9][0-9]{0,11}$/.test(String(row.shikimori_id))
        && row.data && typeof row.data === 'object' && !Array.isArray(row.data)).slice(0, limit);
    };
    let rows, ordered = false;
    if (requestedOrdered) {
      try { rows = await firstPage(true); ordered = rows.length > 0; }
      catch (error) {
        // A preview may be deployed before the DB migration or during rollback.
        // Do not cascade to a second slow request on a timeout or upstream 5xx.
        if (!/upstream failed \(40[04]\)/.test(error.message)) throw error;
      }
    }
    if (!ordered) rows = await firstPage(false);
    if (!rows.length) throw new Error('Catalog returned no public entries');
    const firstCover = ordered && rows.slice(0,EAGER_POSTER_WINDOW)
      .map(row=>homePosterSource(row.data, {catalog:true}).preferred).find(isExternalPoster);
    const lead = firstCover ? leadPoster(firstCover) : '';
    if (lead) res.setHeader('Link','<'+lead+'>; rel=preload; as=image; fetchpriority=high');
    const page = render(rows, indexable, ordered, false, lead);
    return require('./_locale').sendPage(req,res,200,'text/html; charset=utf-8', req.method === 'HEAD' ? '' : page);
  } catch (error) {
    console.error('SEO catalog:', error.message);
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Retry-After', '120');
    return send(res, 503, 'text/plain; charset=utf-8', req.method === 'HEAD' ? '' : 'Каталог временно недоступен. Попробуйте обновить страницу позже.');
  }
};
