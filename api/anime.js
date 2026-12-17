'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {CANONICAL,html,safeImage,plainText,read,send} = require('./_seo');
const {posterApiUrl} = require('../poster-cache-client');
const player = require('../player-core');
const {watchMetadata} = require('../komi-page-meta');
const routeNumber = value => /^[1-9][0-9]{0,5}$/.test(String(value ?? '')) ? Number(value) : null;
function descriptionBoundary(text, limit) {
  if (text.length <= limit) return text.length;
  const head = text.slice(0, limit);
  const lastSentence = Array.from(head.matchAll(/[.!?…][»”"]?(?= )/gu)).pop();
  const boundary = lastSentence ? lastSentence.index + lastSentence[0].length : 0;
  return boundary >= limit / 2 ? boundary : Math.max(0, head.lastIndexOf(' ')) || head.length;
}
function needsExternalPlayerNotice(episodes, animeId) {
  let external = false;
  for (const episode of Array.isArray(episodes) ? episodes : []) {
    if (!episode || typeof episode !== 'object') continue;
    const declared = Object.entries(episode.sources || {}).filter(([,raw]) => player.source(raw).url);
    const sources = player.watchEpisodeSources(
      Object.fromEntries(declared.length ? declared : [['Default',episode.url]]),
      {animeId,season:player.episodeSeason(episode),number:player.episodeNumber(episode)}
    );
    for (const [label,raw] of Object.entries(sources)) {
      if (player.verifiedAdFree(label,raw)) return false;
      if (player.source(raw).kind === 'embed') external = true;
    }
  }
  return external;
}
let watchShell;
function readWatchShell() {
  return fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8')
    // The watch screen needs the full base styles, unlike the home shell.
    // Preserve the cascade, but do not download and parse the overlapping home subset.
    .replace(/<link rel="stylesheet" href="\/komi\.first-paint\.css[^"]*" data-komi-first-paint>\s*/g, '')
    .replace(/(<link rel="stylesheet" href="\/komi\.production\.css[^"]*") media="print" data-komi-deferred-style="base">\s*<noscript>\s*\1>\s*<\/noscript>/g, '$1>')
    // Warm only critical origins. The home poster proxy is not a prerequisite;
    // the fonts still load normally, swap in, and use their original fallback.
    .replace(/<link rel="preconnect" href="https:\/\/(?:wsrv\.nl|fonts\.googleapis\.com|fonts\.gstatic\.com)"[^>]*>\s*/g, '')
    // The inline watch cover is already complete. Fetch the same final CSS
    // in parallel, but let this small, usable first screen paint before it.
    .replace(/<link rel="stylesheet" href="(\/[\w.-]+\.css(?:\?[^"]*)?)">/g, (link,href) =>
      '<link rel="preload" as="style" href="'+href+'"><link rel="stylesheet" media="print" data-komi-watch-css href="'+href+'">'+
      '<noscript>'+link+'</noscript>')
    .replace(/(<script\b[^>]*\bsrc=")\.\//g, '$1/')
    // The player does not need either storefront renderer. Use the same
    // navigation-time module loader as the direct catalog.
    .replace(/<script defer src="\/(komi-collection|komi-shop-v3)(\.js[^"\s]*)"><\/script>/g,
      '<script data-komi-catalog-module="$1" data-src="/$1$2"></script>');
}
function watchEntry(row, title, description, animeUrl) {
  watchShell ||= readWatchShell();
  const id = String(row.shikimori_id);
  const entry = JSON.stringify({id,data:row.data,updatedAt:row.updated_at ?? null}).replace(/</g,'\\u003c');
  const seed = Buffer.byteLength(entry) <= 160000
    ? '<script type="application/json" id="komiWatchEntryData">'+entry+'</script>' : '';
  const cover = '<div id="komiWatchEntry" data-komi-watch-preview><div class="komi-watch-entry-heading">'+
    '<a class="komi-watch-title-back" href="/anime/'+id+'" aria-label="К карточке аниме"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="/assets/navigation-icons.svg#chevron-left"/></svg><span>К аниме</span></a>'+
    '<h1 id="komiWatchEntryTitle" tabindex="-1">'+html(title)+'</h1><span class="komi-watch-entry-meta" aria-hidden="true"></span>'+
    '</div><div class="komi-watch-entry-grid"><span class="komi-watch-entry-screen" aria-hidden="true"></span></div>';
  const noScript = '<noscript><h1>'+html(title)+'</h1><p>Для просмотра нужен JavaScript.</p><a href="/anime/'+id+'">К аниме</a></noscript>';
  return watchShell
    .replace(/<div id="komiWatchEntry"(?: aria-hidden="true")?>/, () => cover)
    .replace(/(<main\s+id="mainContainer"[^>]*>)[\s\S]*?(<\/main>)/i,(_match,open,close)=>open+noScript+close)
    .replace('<head>', '<head><meta name="komi-watch-entry-id" content="'+id+'">')
    .replace(/<title>[\s\S]*?<\/title>/i, () => '<title>'+html(title)+' — KomiAnime</title>')
    .replace(/<meta\s+name="description"[^>]*>/i, () => '<meta name="description" content="'+html(description)+'">')
    .replace(/<link\s+rel="canonical"[^>]*>/i, () => '<link rel="canonical" href="'+html(animeUrl)+'">')
    .replace('</head>', () => '<meta name="robots" content="noindex,follow">'+seed+'</head>');
}
function notFound(req,res) {
  res.setHeader('X-Robots-Tag','noindex, follow');
  const page='<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#050505"><link rel="stylesheet" href="/komi-theme.css?v=20261215-lines"><meta name="robots" content="noindex,follow"><title>Аниме не найдено — KomiAnime</title><link rel="icon" href="/icon.svg"><style>*{box-sizing:border-box}body{background:var(--komi-bg);color:#fff;font:16px/1.5 system-ui;margin:0;padding:24px}main{max-width:540px;margin:12vh auto;padding:24px;background:var(--komi-card);border:1px solid var(--komi-divider);border-radius:24px}h1{font-size:clamp(24px,6vw,38px);margin:12px 0}p{color:var(--komi-muted)}a,button,input{font:inherit}a,button{display:inline-flex;align-items:center;justify-content:center;background:var(--komi-accent);color:var(--komi-accent-ink);padding:12px 16px;border-radius:12px;border:0;text-decoration:none;font-weight:700}a.secondary{background:var(--komi-panel);color:white}form{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}input{min-width:0;flex:1 1 180px;padding:12px;border:1px solid var(--komi-line);border-radius:12px;color:white;background:var(--komi-panel)}nav{display:flex;gap:8px;flex-wrap:wrap}small{color:var(--komi-muted)}a:focus-visible,button:focus-visible,input:focus-visible{outline:2px solid var(--komi-accent);outline-offset:3px}</style></head><body><main><small>KomiAnime · 404</small><h1>Аниме не найдено</h1><p>Возможно, ссылка устарела или тайтл ещё не добавлен. Найди его по названию в каталоге.</p><form action="/catalog" method="get"><input type="search" name="q" aria-label="Название аниме" placeholder="Название аниме" maxlength="120"><button type="submit">Найти</button></form><nav><a href="/catalog">В каталог</a><a class="secondary" href="/">На главную</a></nav></main></body></html>';
  return require('./_locale').sendPage(req,res,404,'text/html; charset=utf-8',req.method==='HEAD'?'':page);
}
module.exports = async function animePage(req,res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow','GET, HEAD');
    return send(res,405,'text/plain; charset=utf-8','Method Not Allowed');
  }
  const rawId = String(req.query?.id ?? '');
  if (!/^[1-9][0-9]{0,11}$/.test(rawId)) {
    return notFound(req,res);
  }
  try {
    if (req.query?.voices === '1') {
      res.setHeader('X-Robots-Tag','noindex');
      const voices = req.method === 'HEAD' ? [] : await read('rpc/stream_title_voices', {p_anime_id:rawId}, {timeoutMs:2500});
      const names = voices.map(row => row.studio_name).filter(name => typeof name === 'string' && name.trim());
      return send(res,200,'application/json; charset=utf-8',req.method === 'HEAD' ? '' : JSON.stringify(names));
    }
    const lookup = {shikimori_id:'eq.'+rawId,limit:1};
    const autoplay = req.query?.autoplay === '1';
    if (req.method === 'HEAD') {
      // Related titles only need an existence check. Require a JSON object
      // without returning the episode sources of every linked title.
      const [match] = await read('anime_catalog', {...lookup,select:'shikimori_id',data:'cs.{}'});
      if (!match) return notFound(req,res);
      if (autoplay) res.setHeader('X-Robots-Tag','noindex, follow');
      return require('./_locale').sendPage(req,res,200,'text/html; charset=utf-8','');
    }
    const rows = await read('anime_catalog', {...lookup,select:autoplay ? 'data,updated_at' : 'data'});
    const row = rows[0];
    if (!row || !row.data || typeof row.data !== 'object') {
      return notFound(req,res);
    }
    const data = row.data;
    const localized = require('../komi-locale').media(data);
    const uaTitle = plainText(localized.title).slice(0,180);
    const uaDescription = plainText(localized.description);
    const uaPreview = uaDescription.slice(0,descriptionBoundary(uaDescription,365));
    const alternate = value=>value?' data-komi-uk="'+html(value)+'"':'';
    const title = (plainText(data.title) || plainText(data.originalTitle) || 'Без названия').slice(0,180);
    const description = plainText(data.desc || data.description || '').replace(/ +(?=[,;:.!?])/gu,'')
      || ('Информация, постер и серии аниме «'+title+'» в каталоге KomiAnime.');
    const metaEnd = descriptionBoundary(description, 154);
    const excerpt = description.slice(0, metaEnd);
    const metaDescription = excerpt + (metaEnd < description.length && !/[.!?…»”"]$/u.test(excerpt) ? '…' : '');
    const previewEnd = descriptionBoundary(description, 365);
    const preview = description.slice(0, previewEnd);
    const originalPoster = safeImage(data.poster || data.banner);
    const poster = posterApiUrl(originalPoster);
    const directPosterAttr = poster !== originalPoster ? ' data-poster-direct="'+html(originalPoster)+'"' : '';
    const animePath = '/anime/' + rawId;
    const animeUrl = CANONICAL + animePath;
    const watchUrl = animePath + '#player';
    if (autoplay) {
      res.setHeader('X-Robots-Tag','noindex, follow');
      return require('./_locale').sendPage(req,res,200,'text/html; charset=utf-8',watchEntry({...row,shikimori_id:rawId},title,metaDescription,animeUrl));
    }
    const format = player.titleTypeLabel(data);
    const movie = format === 'Фильм';
    const year = player.titleReleaseYear(data);
    const rating = Number(data.shikiRating ?? data.rating);
    const genres = Array.isArray(data.genres) ? data.genres.slice(0,12).map(plainText).filter(Boolean) : [];
    const inventory = player.episodeInventory(Array.isArray(data.episodes)
      ? {episodes:data.episodes} : data, rawId);
    const {mainCount, extraCount} = inventory;
    const count = mainCount + extraCount;
    const episodeCopy = [mainCount ? (movie ? 'Фильм доступен.' : 'Доступно серий: ' + mainCount + '.') : '',
      extraCount ? 'Дополнительных выпусков: ' + extraCount + '.' : ''].filter(Boolean).join(' ')
      || (player.announcedRelease(data,year) ? 'Анонс. Серий для просмотра пока нет.' :
        movie ? 'Фильм пока недоступен.' : 'Серии пока не добавлены.');
    const scheduledNumber=Number(data.nextEpisodeNumber);
    const scheduledAt=Date.parse(data.nextEpisodeAt||data.next_episode_at||data.nextEpisodeDate);
    const availableEpisodes=player.playableQuarantinedTitleEpisodes(Array.isArray(data.episodes)?data.episodes:[],rawId);
    const seasons = [...new Set(availableEpisodes.map(player.episodeSeason))].sort((a,b)=>a-b);
    const playable = seasons.flatMap(season => player.seasonEpisodes(availableEpisodes,season)
      .map(episode => {
        const number = player.episodeNumber(episode);
        return {season, number, slots:episode.slots, voices:Object.keys(player.watchEpisodeSources(episode.sources,{animeId:rawId,season,number}))};
      }).filter(episode => episode.number && episode.voices.length));
    const episodeSeason = routeNumber(req.query?.season), episodeNumber = routeNumber(req.query?.episode);
    const matchingEpisodes = episodeNumber ? playable.filter(episode => episode.number === episodeNumber &&
      (!episodeSeason || episode.season === episodeSeason)) : [];
    const exactEpisode = matchingEpisodes.length === 1 ? matchingEpisodes[0] : null;
    const episodeUrl = ({season, number}) => animePath + '?season=' + season + '&amp;episode=' + number + '#player';
    const studios = (Array.isArray(data.studios) ? data.studios : [data.studio])
      .map(studio => plainText(typeof studio === 'object' ? studio?.name || '' : studio || '')).filter(Boolean).slice(0,6);
    const original = plainText(data.originalTitle || data.english || '');
    const duration = Number(data.durationMinutes || data.episodeDurationMinutes);
    const status = String(data.releaseStatus || data.status || '').toLowerCase();
    const release = /^(released|finished|вышло|завершено)$/.test(status) ? 'Вышло' :
      /^(ongoing|releasing|онгоинг|выходит)$/.test(status) ? 'Выходит' : player.announcedRelease(data,year) ? 'Анонс' : '';
    const metadata = [year, format, count ? 'Серии: ' + count : '', release, rating > 0 && rating <= 10 ? '★ ' + rating.toFixed(1) : ''].filter(Boolean);
    const bento = [
      ['Тип',format],['Год / сезон', [year,plainText(data.seasonName || '')].filter(Boolean).join(' · ')],
      ['Статус',release],['Эпизоды',count ? String(count) : '—'],['Студия',studios.join(', ')],
      ['Возрастной рейтинг',plainText(data.ageRating || data.age_rating || data.contentRating || '')],
      ['Оценка',rating > 0 && rating <= 10 ? rating.toFixed(1) + ' / 10' : ''],
      ['Жанры',genres.join(', ')],['Первоисточник',plainText(data.sourceType || data.sourceMaterial || '')],
      ['Длительность',Number.isInteger(duration) && duration > 0 && duration <= 360 ? duration+' мин.' : '']
    ];
    const coverage = new Map();
    for (const episode of playable) {
      for (const voice of new Set(episode.voices.map(player.playbackVoiceLabel).filter(Boolean)))
        coverage.set(voice, (coverage.get(voice) || 0) + 1);
    }
    const translations = [...coverage.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8)
      .map(([voice,n])=>html(voice) + (n < playable.length ? ' ('+n+' из '+playable.length+')' : '')).join(', ');
    const playableLinks = playable.slice(0,24).map(episode => '<a class="action" href="'+episodeUrl(episode)+'">' +
      (seasons.length > 1 ? 'Сезон '+episode.season+' · ' : '') + 'Серия '+episode.number+'</a>').join('');
    const lastAvailable=Array.isArray(data.episodes)?availableEpisodes.reduce((max,ep)=>Math.max(max,Number(ep?.number)||0),0):count;
    const scheduleNote=Number.isSafeInteger(scheduledNumber)&&scheduledNumber>lastAvailable&&Number.isFinite(scheduledAt)
      ? 'Серия '+scheduledNumber+' по расписанию: '+new Date(scheduledAt).toLocaleString('ru-RU',{timeZone:'UTC',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})+' (UTC). Озвучка может появиться позже.':'';
    const external = needsExternalPlayerNotice(availableEpisodes,rawId);
    const watchLabel=count?'▷ Смотреть онлайн':'Список серий';
    const resumeEntries = html(JSON.stringify(playable.map(({season,number,slots})=>({season,number,slots}))));
    const showWatchAction = count > 0 || (!player.isQuarantinedCvhAnime(rawId) && !player.announcedRelease(data,year));
    const externalNotice=external
      ? '<aside class="watch-source-note" aria-label="О плеере"><strong>Доступен внешний плеер</strong><span>Возможна реклама. Плеер не передаёт KomiAnime позицию просмотра.</span></aside>' : '';
    const type = movie ? 'Movie' : format === 'Сериал' ? 'TVSeries' : 'CreativeWork';
    const coverUrl = poster.startsWith('https:') ? poster : CANONICAL + poster;
    const share = exactEpisode ? watchMetadata({id:rawId,title,description:metaDescription,poster:coverUrl,
      season:exactEpisode.season,episode:exactEpisode.number}) : null;
    const schema = {
      '@type':type, '@id':animeUrl+'#title', name:title, url:animeUrl,
      image:coverUrl, description:metaDescription
    };
    if (original && original.toLowerCase() !== title.toLowerCase()) schema.alternateName=original;
    if (year) schema.datePublished=String(year);
    if (genres.length) schema.genre=genres;
    const pathItems = [
      {name:'Главная', path:'/'}, {name:'Каталог аниме', path:'/catalog'}, {name:title, path:animePath}
    ];
    const breadcrumbs = {
      '@type':'BreadcrumbList', '@id':animeUrl+'#breadcrumbs',
      itemListElement:pathItems.map(({name,path},index)=>({
        '@type':'ListItem', position:index+1, name, item:CANONICAL+path
      }))
    };
    const jsonLd = JSON.stringify({
      '@context':'https://schema.org', '@graph':[
        {
          '@type':'WebPage', '@id':animeUrl+'#webpage', url:animeUrl, name:title,
          inLanguage:'ru', mainEntity:{'@id':schema['@id']}, breadcrumb:{'@id':breadcrumbs['@id']},
          isPartOf:{'@type':'WebSite','@id':CANONICAL+'/#website',name:'KomiAnime',url:CANONICAL+'/'}
        }, schema, breadcrumbs
      ]
    }).replace(/</g,'\\u003c');
    const breadcrumbLinks = pathItems.map(({name,path},index)=>
      index===pathItems.length-1 ? '<span aria-current="page">'+html(name)+'</span>' :
      '<a href="'+path+'">'+html(name)+'</a>').join('<span aria-hidden="true"> / </span>');
    const richTitle = html(share?.title || title+' — KomiAnime');
    const desc = html(metaDescription);
    const page = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#09090D"><link rel="stylesheet" href="/komi-theme.css?v=20261215-lines">
<meta name="komi-anime-id" content="${rawId}"><script async src="/anime-watch-bridge.js?v=20261213-studio-voices"></script>
<style>.komi-stream-voices:not([hidden]){display:flex;flex-wrap:wrap;gap:4px;min-width:0;max-width:100%}.komi-stream-voices>span{padding:3px 7px;border-radius:5px;background:#111116;color:#f3f3f5;font-size:.75rem;overflow-wrap:anywhere}</style>
<title>${richTitle}</title><meta name="description" content="${desc}">
<meta name="robots" content="index,follow,max-image-preview:large"><link rel="canonical" href="${animeUrl}">
<link rel="icon" type="image/svg+xml" href="/icon.svg">
<link rel="stylesheet" href="/komi-journey.css?v=20261214-obsidian-v2">
<link rel="stylesheet" href="/komi-mobile.css?v=20261214-obsidian-v2">
    <link rel="stylesheet" href="/player-profile-obsidian.css?v=20261214-obsidian-v2">
<link rel="stylesheet" href="/komi-bottom-nav.css?v=20261214-obsidian-v2">
<link rel="stylesheet" href="/komi-title-obsidian.css?v=20261215-lines">
<link rel="stylesheet" href="/komi-comments.css?v=20261207-monochrome-title">
<link rel="stylesheet" href="/komi-catalog-surfaces.css?v=20261214-obsidian-v2">
<meta property="og:type" content="website"><meta property="og:locale" content="ru_RU">
<meta property="og:site_name" content="KomiAnime">
<meta property="og:title" content="${richTitle}">
<meta property="og:description" content="${desc}"><meta property="og:url" content="${html(share?.shareUrl || animeUrl)}">
<meta property="og:image" content="${html(coverUrl)}">
<meta property="og:image:secure_url" content="${html(coverUrl)}">
<meta property="og:image:alt" content="Постер аниме «${html(title)}»">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${richTitle}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${html(coverUrl)}">
<meta name="twitter:image:alt" content="Постер аниме «${html(title)}»">
<script defer src="/komi-ref-capture.js?v=20261121"></script>
<link rel="stylesheet" href="/komi-locale.css?v=20261214-obsidian-v2">
<script defer src="/komi-uk.js?v=20261214-mono"></script>
<script defer src="/komi-locale.js?v=20261214-obsidian-v2"></script>
<script defer src="/poster-cache-client.js?v=20261205-ui-polish"></script>
<script defer src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0"></script>
<script defer src="/catalog-quick-actions.js?v=20261207-monochrome-cards"></script>
<script defer src="/player-core.js?v=20261214-mono"></script>
<script defer src="/komi-comments.js?v=20261209-profile-display-avatar"></script>
<script defer src="/komi-title-status.js?v=20261207-title-comments-auth"></script>
<script defer src="/anime-details.js?v=20261217-title-probes"></script>
<script defer src="/komi-mobile-motion.js?v=20261205-mobile"></script>
<script type="application/ld+json">${jsonLd}</script>
<style>*,*:before,*:after{box-sizing:border-box}body{margin:0;background:var(--komi-bg);color:var(--komi-ink);font:16px/1.6 system-ui,sans-serif}a{color:inherit}header{padding:22px max(24px,5vw);border-bottom:1px solid var(--komi-divider)}header a{text-decoration:none;font-weight:800;font-size:20px}main{max-width:1080px;margin:52px auto;padding:0 24px;display:grid;grid-template-columns:minmax(180px,300px) 1fr;gap:38px}img{display:block;width:100%;border-radius:18px;background:var(--komi-card);border:1px solid var(--komi-divider)}h1{font-size:clamp(28px,4vw,48px);line-height:1.2;margin:0 0 18px}p{color:var(--komi-muted)}small{color:var(--komi-muted)}.actions{display:flex;flex-wrap:wrap;gap:14px;margin:24px 0}.action{display:inline-flex;padding:13px 22px;border:1px solid var(--komi-line);border-radius:12px;text-decoration:none;font-weight:700;background:var(--komi-card)}.primary{background:var(--komi-accent);color:var(--komi-accent-ink)}@media(max-width:650px){header{padding:14px 16px}main{grid-template-columns:1fr;margin:16px auto;padding:0 16px;gap:14px}main>div{display:flex;justify-content:center}img{width:auto;height:clamp(155px,32vh,220px);max-width:100%;object-fit:contain}h1{font-size:clamp(23px,7vw,31px);margin-bottom:6px}.actions{margin:12px 0;gap:8px}.action{padding:11px 14px}.actions .primary{width:100%;justify-content:center}}</style>
<style>.watch-source-note{display:grid;gap:2px;margin:0 0 16px;padding:12px 15px;border:1px solid var(--komi-divider);border-radius:12px;background:var(--komi-card);color:var(--komi-muted);font-size:14px;line-height:1.45}.watch-source-note strong{color:var(--komi-ink);font-size:15px}.action:focus-visible,summary:focus-visible{outline:2px solid var(--komi-accent);outline-offset:4px}article summary{width:fit-content;padding:10px 0;font-weight:700;cursor:pointer}.title-breadcrumbs{flex-basis:100%;display:flex;flex-wrap:wrap;gap:8px;font-size:14px}.page-footer{display:flex;flex-wrap:wrap;gap:18px;max-width:1080px;margin:0 auto 24px;padding:16px 24px;border-top:1px solid var(--komi-divider);color:var(--komi-muted)}</style>
</head><body class="komi-journey-detail" data-komi-standalone-nav><header class="komi-hub-overlay komi-standalone-header" aria-label="KomiAnime"><a href="/" class="komi-journey-brand" data-komi-route="home" aria-label="KomiAnime — на главную"><img src="/komi-obsidian-mark.svg" width="34" height="34" alt=""><span>KOMI</span></a><nav class="komi-journey-nav" aria-label="Основная навигация"><a href="/" aria-label="Главная"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#house"/></svg><span>Главная</span></a><a href="/catalog" aria-label="Каталог"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#library-big"/></svg><span>Каталог</span></a><a href="/#mine" aria-label="Мои списки"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#bookmark"/></svg><span>Мои списки</span></a><a href="/collection" aria-label="Коллекции"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><use href="/assets/navigation-icons.svg#layers"/></svg><span>Коллекции</span></a><a href="/?watch-party=1" aria-label="Watch Party"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#tv"/></svg><span>Watch Party</span></a></nav><div class="komi-top-account"><a class="komi-top-control" href="/?panel=search" aria-label="Быстрый поиск" title="Быстрый поиск"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#search"/></svg></a><a class="komi-top-control" href="/?panel=friends" aria-label="Люди и друзья" title="Люди и друзья"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#users"/></svg></a><a class="komi-top-control" href="/?panel=notifications" aria-label="Уведомления" title="Уведомления"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#bell"/></svg></a><details class="komi-standalone-account"><summary aria-label="Аккаунт"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#user"/></svg></summary><div class="komi-standalone-panel"><a href="/shop">Магазин AniCoin</a><a href="/?watch-party=1">Watch Party</a><a href="/profile"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#user"/></svg>Профиль</a><a href="/collection"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#layers"/></svg>Коллекции и паки</a><a href="/premium.html"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#crown"/></svg>Komi Premium</a><a href="/partners"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#handshake"/></svg>Партнёры</a><a href="/?panel=random"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#shuffle"/></svg>Случайное аниме</a><a href="/?panel=settings"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#settings"/></svg>Настройки</a><a href="/schedule"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#calendar-days"/></svg>Календарь серий</a></div></details></div><nav class="komi-bottom-nav" aria-label="Основная навигация"><a href="/" aria-label="Главная"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#house"/></svg><span>Главная</span></a>
<a href="/catalog" aria-current="location" aria-label="Каталог"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#library-big"/></svg><span>Каталог</span></a>

<a href="/#mine" aria-label="Списки"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#bookmark"/></svg><span>Списки</span></a>
<a href="/collection" aria-label="Коллекции"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#layers"/></svg><span>Коллекции</span></a>
<a href="/profile" aria-label="Профиль"><svg class="komi-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="/assets/navigation-icons.svg#user"/></svg><span>Профиль</span></a></nav></header><main>
${originalPoster !== '/anime-artwork.svg' ? '<div class="komi-title-backdrop" aria-hidden="true"><img src="'+html(poster)+'" alt="" referrerpolicy="no-referrer"></div>' : ''}
<aside class="komi-title-sidebar" aria-label="Постер">
<div class="komi-journey-detail-art" data-poster-loading><img id="komiSeoPoster" data-komi-poster src="${html(poster)}"${directPosterAttr} referrerpolicy="no-referrer" alt="Постер: ${html(title)}" loading="eager" width="300" height="450"></div>
</aside>
<article><h1${alternate(uaTitle)}>${html(title)}</h1>${original && original !== title ? '<p class="komi-title-original">'+html(original)+'</p>' : ''}<ul class="komi-title-metadata" aria-label="Сведения об аниме">${metadata.map(value=>'<li>'+html(value)+'</li>').join('')}</ul>

<section class="komi-title-description" aria-label="Описание"><p${alternate(uaPreview+(uaPreview.length<uaDescription.length?'…':''))}>${html(preview)}${previewEnd < description.length && !/[.!?…»”"]$/u.test(preview) ? '…' : ''}</p>
${previewEnd < description.length ? '<details class="komi-title-synopsis"><summary><span class="komi-synopsis-expand">Развернуть</span><span class="komi-synopsis-collapse">Свернуть</span></summary><p'+alternate(uaDescription)+'>'+html(description)+'</p></details>' : ''}
</section>
<div class="actions komi-journey-title-actions">${showWatchAction ? '<a class="action primary" id="komiTitleWatchAction" data-resume-entries="'+resumeEntries+'" data-explicit-episode="'+(exactEpisode?'1':'0')+'" href="'+(exactEpisode ? episodeUrl(exactEpisode) : watchUrl)+'">'+(exactEpisode ? 'Смотреть серию '+exactEpisode.number : watchLabel)+'</a>' : ''}
${count ? '<a class="action komi-title-party" href="/?watch-party=1&amp;title='+rawId+'">Создать Watch Party</a>' : ''}
<a class="action" id="komiTitleListLink" href="/?anime=${rawId}&amp;list=1"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4z"/></svg>В список</a>
<div class="komi-title-status" id="komiTitleStatus" data-anime-id="${rawId}" data-anime-title="${html(title)}" hidden>
<button type="button" class="action komi-card-quick-toggle komi-title-status-button" aria-label="Статус просмотра" aria-expanded="false" aria-controls="komiTitleStatusMenu">В список</button>
<div class="komi-card-quick-menu" id="komiTitleStatusMenu" role="group" aria-label="Статус просмотра" hidden></div>
</div></div>
<p class="komi-title-status-feedback" id="komiTitleStatusFeedback" role="status"></p>
<dl class="komi-title-bento" aria-label="Характеристики аниме">${bento.map(([label,value])=>'<div class="komi-title-bento-cell"><dt>'+html(label)+'</dt><dd>'+html(value || '—')+'</dd></div>').join('')}
<div class="komi-title-bento-cell" id="komiTitleVoices"${translations ? '' : ' hidden'}><dt>Озвучка</dt><dd>${translations ? translations+(coverage.size>8?' и ещё '+(coverage.size-8):'') : ''}</dd></div></dl>
<details id="komiSeoRelations" open><summary>Связанное и хронология</summary><p role="status"></p><ul><li data-komi-current-relation><div class="komi-title-relation-current" aria-current="page"><span class="komi-title-relation-art" aria-hidden="true">K<img src="${html(poster)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span><span><small>Текущий тайтл${year ? ' · '+html(year) : ''}</small><strong>${html(title)}</strong></span></div></li></ul></details>
${seasons.length > 1 ? '<nav class="komi-journey-seasons" aria-label="Сезоны">' + seasons.map(number => {
  const first=playable.find(episode=>episode.season===number);
  return first ? '<a class="action" href="'+episodeUrl(first)+'"'+(number===(exactEpisode?.season || seasons[0])?' aria-current="true"':'')+'>Сезон '+number+'</a>' : '';
}).join('') + '</nav>' : ''}

<p>${html(episodeCopy)}</p>
${scheduleNote?'<p role="status">'+html(scheduleNote)+'</p>':''}
${externalNotice}


${playableLinks ? '<section aria-labelledby="komiSeoEpisodes"><h2 id="komiSeoEpisodes">Доступные серии</h2><div class="actions">'+playableLinks+'</div>'+
  (playable.length>24 ? '<a href="'+watchUrl+'">Все серии</a>' : '')+'</section>' : ''}
<p id="komiSeoWatchNotice" role="status" aria-live="polite"></p>
</article><section id="komiSeoRecommendations" aria-labelledby="komiSeoRecommendationsTitle"><h2 id="komiSeoRecommendationsTitle">Похожие аниме</h2><p class="komi-seo-recommendation-source">Рекомендации AniList</p><div class="komi-seo-recommendation-grid" aria-busy="true">${'<span class="komi-seo-recommendation-skeleton" aria-hidden="true"></span>'.repeat(6)}</div><p role="status" aria-live="polite"></p><noscript><p><a href="/catalog">Посмотреть каталог аниме</a></p></noscript></section><div id="komiTitleComments"></div></main><footer class="page-footer" aria-label="О KomiAnime"><nav class="title-breadcrumbs" aria-label="Путь к странице">${breadcrumbLinks}</nav><a href="/about">О проекте</a><a href="/contacts">Контакты</a></footer></body></html>`;
    return require('./_locale').sendPage(req,res,200,'text/html; charset=utf-8',page);
  } catch(e) {
    console.error('SEO anime page:',e.message);
    res.setHeader('X-Robots-Tag','noindex');
    return send(res,503,'text/plain; charset=utf-8','Каталог временно недоступен');
  }
};
