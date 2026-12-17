/* Komi Home Discovery.
 * Presentation only: receives existing catalog, progress and handlers.
 * No new client-side database reads or writes.
 */
(function (root) {
  'use strict';
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => (
    {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]
  ));
  function rating(anime) {
    const raw = anime && anime.shikiRating;
    const score = Number(raw);
    if (Number.isFinite(score) && score > 0) return score.toFixed(1);
    // Preserve supplied text as plain, escaped text (never as HTML).
    return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 80) : '—';
  }
  function score(anime) { return Number(anime && anime.shikiRating) || 0; }
  function count(anime) {
    return Math.max(0, Number(anime && anime.episodeCount) ||
      (Array.isArray(anime && anime.episodes) ? anime.episodes.length : 0));
  }
  function id(anime) {
    const value = String(anime?.id ?? anime?.anime_id ?? anime?.shikimori_id ?? anime?.shikimoriId ?? '');
    return /^[1-9][0-9]{0,14}$/.test(value) ? value : '';
  }
  const shelfId = anime => root.KomiHomeReleases?.canonicalId(anime) || id(anime);
  function collectionAction(kind) {
    return 'data-komi-onclick="openKomiCollection(\'' + kind + '\')"';
  }
  function shelf(title, subtitle, list, kind, renderCard, classname, sectionId = '', headingExtra = '', staticMarkup = false) {
    if (!list.length) return '';
    // On small screens each shelf is a preview; keep the full collection via
    // the existing 'Смотреть все' action. This cuts DOM and poster requests.
    const compact = !staticMarkup && typeof root.matchMedia === 'function' &&
      root.matchMedia('(max-width: 767px)').matches;
    const visible = compact && kind ? list.slice(0, 7) : list;
    const target = sectionId ? ' id="' + sectionId + '" tabindex="-1" aria-labelledby="' + sectionId + '-title"' : '';
    const headingId = sectionId ? ' id="' + sectionId + '-title"' : '';
    return '<section class="komi-home-shelf komi-feature-section ' + (classname || '') + '"' + target + '>' +
      '<div class="komi-home-heading"><div><h2' + headingId + '>' + escape(title) + '</h2>' +
      (subtitle ? '<p class="komi-home-subtitle">' + escape(subtitle) + '</p>' : '') + '</div>' +
      (kind ? '<button type="button" class="komi-home-all" ' + collectionAction(kind) +
        '>Смотреть все</button>' : '') + headingExtra + '</div>' +
      '<div class="komi-home-rail' + (staticMarkup ? '' : ' komi-home-rail-pending') + '"' + (sectionId ? ' id="' + sectionId + '-rail"' : '') +
      (staticMarkup ? '>' : ' aria-busy="true"><template data-komi-lazy-shelf>') + visible.map(renderCard).join('') +
      (staticMarkup ? '' : '</template>') + '</div></section>';
  }
  const winterShelfId = 'winter-picks';
  const winterRailId = winterShelfId + '-rail';
  const winterTitle = 'Что посмотреть под пледом';
  // Public catalogue entries, fixed so the lineup is ready before hydration.
  const winterPicks = [
    ['34798', 'Лагерь на свежем воздухе', 2018, 'tv', 'e58d27c35b9f206142bc6154f5109ef2'],
    ['759', 'Однажды в Токио', 2003, 'movie', '406f8100e8d3bc7a49076752e3b2139d'],
    ['55866', 'Любовь с кончиков пальцев', 2024, 'tv', 'main_alt-c8aac09ea1534889febd49a3bff40446'],
    ['35839', 'Дальше, чем космос', 2018, 'tv', 'main_alt-69c3f83bfb6f5ca1a1dd7384d8e7f64f'],
    ['4224', 'Торадора!', 2008, 'tv', 'ee965886debe76031ab2a1a9cf816c75'],
    ['55115', 'Консьерж универмага «Арктика»', 2023, 'movie', 'main_alt-5ae3ec77afa3cf5d00ce918f00cc307c'],
    ['31043', 'Город, в котором меня нет', 2016, 'tv', 'main_alt-d8dc8bb4a803602b9c9a1851adfc1994'],
    ['7311', 'Исчезновение Харухи Судзумии', 2010, 'movie', '384ecae2de622d795fb9427342d40515'],
    ['52173', 'Ледяной парень и классная девушка-коллега', 2023, 'tv', 'main_alt-be56950ee178c9a91b656669a8c87418'],
    ['12355', 'Волчьи дети Амэ и Юки', 2012, 'movie', '3de181082ca8aeaf103b2ccbe8f88107'],
    ['36028', 'Золотое божество', 2018, 'tv', 'main_alt-b6c0e7e8744894c20a1ec04c465ec7b2'],
    ['16417', 'Магазинчик Тамако', 2013, 'tv', '3d9590370a0e676ba0596ccaf8fe3786'],
    ['1689', 'Пять сантиметров в секунду', 2007, 'movie', '2676c34a877b5459af5d99f989dccc70'],
    ['1530', 'Канон (2006)', 2006, 'tv', 'main_alt-964fb6d8748da08ac4813ca4ae000d56'],
    ['18245', 'Белый альбом 2', 2013, 'tv', 'main_alt-473cf19f133fff123bf8392ae137d0cd'],
    ['35838', 'Девушки в последнем путешествии', 2017, 'tv', '7d59119cb12c5f2858eff2b351240552']
  ].map(([id, title, year, type, poster]) => ({
    id, title, year, type, poster: 'https://shikimori.io/uploads/poster/animes/' + id + '/' + poster + '.jpeg'
  }));
  const genreOptions = [
    {name:'Экшен',subtitle:'Бои и приключения',icon:'shuffle',choices:['Экшен']},
    {name:'Романтика',subtitle:'Любовь и отношения',icon:'bookmark',choices:['Романтика']},
    {name:'Фэнтези',subtitle:'Магия и приключения',icon:'sparkles',choices:['Фэнтези']},
    {name:'Комедия',subtitle:'Юмор и пародии',icon:'users',choices:['Комедия']},
    {name:'Исекай',subtitle:'Другие миры',icon:'layers',choices:['Исекай','Исэкай','Isekai']},
    {name:'Детектив',subtitle:'Тайны и расследования',icon:'search',choices:['Детектив']},
    {name:'Повседневность',subtitle:'Обычная жизнь',icon:'calendar-days',choices:['Повседневность']}
  ];
  function genreShelf(animeList) {
    const label = value => String(value).trim().toLocaleLowerCase('ru-RU');
    const genres = new Set();
    for (const anime of animeList) for (const genre of Array.isArray(anime.genres) ? anime.genres : [])
      genres.add(label(genre));
    return '<section class="komi-home-genres komi-feature-section" aria-label="Выбор жанра">' +
      '<div class="komi-home-heading"><div><h2>Жанры</h2>' +
      '<p class="komi-home-subtitle">Аниме по жанрам</p></div></div>' +
      '<div class="komi-home-genre-rail">' + genreOptions.map(option => {
        const available = option.choices.some(name => genres.has(label(name)));
        return '<button type="button" class="komi-home-genre-card"' +
          (available ? ' data-komi-genre="' + escape(option.name) + '"' :
            ' disabled title="Тайтлов в этой категории пока нет"') +
          '><span class="komi-home-genre-symbol" aria-hidden="true">' + homeIcon(option.icon) + '</span>' +
          '<span class="komi-home-genre-name">' + escape(option.name) + '</span> ' +
          '<span class="komi-home-genre-caption">' + escape(option.subtitle) + '</span></button>';
      }).join('') + '</div></section>';
  }
  function homeIcon(name) {
    return '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="/assets/navigation-icons.svg#' +
      name + '"/></svg>';
  }
  function heroChevron(direction) { return homeIcon(direction === 'left' ? 'chevron-left' : 'chevron-right'); }
  function railControls(railId, label) {
    const button = (direction, name) => '<button class="komi-home-rail-button" type="button" data-komi-rail-scroll="' +
      direction + '" aria-label="' + name + '" aria-controls="' + railId + '" aria-disabled="true">' + heroChevron(direction) + '</button>';
    return '<div class="komi-home-rail-controls" role="group" aria-label="' + label + '">' +
      button('left', 'Листать назад') + button('right', 'Листать вперёд') + '</div>';
  }
  function artworkImage(anime, context, loading, className = '', deferHero = false, heroSource = '') {
    const source = anime.banner || anime.poster;
    const directSource = className === 'komi-hub-hero-art' && typeof source === 'string'
      ? source.replace(/(https:\/\/shikimori\.(?:io|one)\/system\/animes\/)preview(\/[1-9]\d*\.jpe?g(?:\?\d+)?)/i, '$1original$2')
      : source;
    const direct = typeof directSource === 'string' && /^https:\/\//i.test(directSource)
      ? ' data-poster-direct="' + escape(directSource) + '"' : '';
    // Keep native resolution for the main artwork; compact proxies belong to cards.
    const fullCover = anime.coverImage?.extraLarge || anime.coverImage?.large;
    const actualSrc = heroSource || (typeof fullCover === 'string' && /^https:\/\/[^\s"<>]+$/i.test(fullCover) ? fullCover : '') ||
      (direct ? directSource : context.artwork(anime));
    const deferred = className === 'komi-hub-hero-art' && deferHero;
    return '<img class="' + className + '" src="' + (deferred ? '/anime-artwork.svg' : escape(actualSrc)) +
      '" alt="" loading="' + loading + '" decoding="async" referrerpolicy="no-referrer"' +
      (deferred ? ' data-komi-hero-deferred-src="' + escape(actualSrc) + '"' : '') +
      (className === 'komi-hub-hero-art' && loading === 'eager' ? ' fetchpriority="high"' : '') + direct +
      ' data-komi-onerror="komiCardPosterFallback(this)">';
  }

  function heroArtwork(anime) {
    const dailyArt = root.KomiHeroDaily?.artwork(id(anime));
    if (dailyArt) return {banner:dailyArt,wide:true,daily:true};
    const valid = url => typeof url === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(url);
    const custom = [anime.banner_url, anime.bannerUrl].find(valid);
    // Public cards omit hero metadata. Reuse the verified seed banner for this
    // exact ID/cover through hydration, without changing catalog posters or
    // overriding a different live cover or legacy custom banner.
    const seed = Array.isArray(root.KomiHomeSeed)
      ? root.KomiHomeSeed.find(item => id(item) === id(anime)) : null;
    const seeded = seed && anime.poster === seed.poster &&
      (anime.banner || anime.poster) === (seed.banner || seed.poster) && valid(seed.banner_url)
      ? seed.banner_url : '';
    const banner = custom || seeded || [anime.bannerImage,anime.banner].find(url=>valid(url) && url!==anime.poster) || '';
    // Only the checked seed asset has known landscape dimensions before load.
    return {banner, wide:Boolean(seeded && banner === seeded)};
  }
  function planButton(animeId, status) {
    if (!animeId) return '';
    const label = status === 'В планах' ? 'Убрать из планов' : status ? 'Уже в списке' : 'Добавить в планы';
    return '<button type="button" class="stream-plan" data-plan-id="' + animeId +
      '" aria-label="' + label + '" title="' + label + '" aria-pressed="' + Boolean(status) +
      '" data-komi-onclick="toggleHeroAnimeList(\'' + animeId + '\')">' +
      (status ? homeIcon('check') : homeIcon('plus')) +
      '</button>';
  }
  function hero(slides, context) {
    if (!slides.length) return '';
    const slideCount = slides.length;
    const index = ((Number(context.currentSlideIndex) || 0) % slideCount + slideCount) % slideCount;
    const playSvg = homeIcon('play');

    return '<section class="komi-home-hero" aria-label="Рекомендуем посмотреть">' +
      '<div class="hero-slider-container" id="heroSlider" data-komi-still-only role="group" aria-roledescription="карусель" aria-label="Подборка KomiAnime">' +
      '<div class="hero-slides-wrapper">' + slides.map((anime, i) => {
        const animeId = id(anime);
        // Shikimori IDs match MAL IDs; internal routes always use Komi's own ID.
        const malId = String(anime.shikimoriId || anime.idMal || anime.malId || animeId);
        const {banner, wide, daily} = heroArtwork(anime);
        const still = Array.isArray(anime.screenshots)
          ? anime.screenshots.find(url => typeof url === 'string' && /^https:\/\//i.test(url)) : '';
        const year = context.year(anime);
        // The cold seed may contain a fragment; hydrated details carry the full synopsis.
        // Do not slice either layout variant here: CSS owns the two visible lines.
        const full = anime.komiDetailsLoaded === true || anime.komiFullDescription === true;
        const seeded = !full && Array.isArray(root.KomiHomeSeed)
          ? root.KomiHomeSeed.find(item => id(item) === animeId && item.komiFullDescription === true) : null;
        const uk = root.KomiLocale?.media(anime);
        const ukDescription = uk?.description ? root.KomiDescription?.hero(malId,uk.description,{live:true}) : '';
        const description = root.KomiDescription?.hero(malId, seeded?.desc ?? anime.desc, {live:full || Boolean(seeded)}) || '';
        const playable = typeof context.playable === 'function'
          ? context.playable(anime) : anime.syncStatus === 'synced' && count(anime) > 0;
        const format = String(context.type?.(anime) || anime.type || '').trim();
        const code = /^(?:тв(?: сериал)?|tv(?: series)?|сериал)$/i.test(format) ? 'TV' :
          /^(?:ona|ova)$/i.test(format) ? format.toUpperCase() :
          /^(?:film|movie|фильм)$/i.test(format) ? 'Фильм' : format;
        const states = {ongoing:'Выходит',released:'Вышло',finished:'Вышло',announced:'Анонс',anons:'Анонс'};
        const key = String(anime.status || anime.releaseStatus || '').toLowerCase();
        const status = Object.hasOwn(states,key) ? states[key] : '';
        const age = String(anime.age_rating || anime.ageRating || '');
        const episodes = Number(anime.episodeCount);
        const amount = playable && status && Number.isSafeInteger(episodes) && episodes > 0 && code !== 'Фильм' ? episodes + ' сер.' : '';
        const facts = [score(anime) > 0 ? '★ ' + score(anime).toFixed(2) : '',
          [year,code,status,amount].filter(Boolean).join(' · '), /^(0|6|12|16|18)\+$/.test(age) ? age : ''].filter(Boolean).map(escape);
        const route = '/anime/' + animeId;
        const active = i === index;
        return '<article class="' + (wide ? 'hero-slide komi-hd-wide' : 'hero-slide komi-hd-poster') +
          (active ? ' active' : '') + '"' +
          ' data-komi-anime-id="' + escape(malId) + '"' +
          (animeId ? ' data-komi-hero-title-id="' + animeId + '"' : '') +
          (banner ? ' data-komi-hero-banner="' + escape(banner) + '"' : '') +
          (daily ? ' data-komi-daily-art="true"' : '') +
          (still ? ' data-komi-hero-still="' + escape(still) + '"' : '') +
          ' aria-hidden="' + (active ? 'false' : 'true') + '"' +
          (active ? '' : ' inert') +
          ' aria-label="' + escape(anime.title) + '">' +
          artworkImage(anime, context, active ? 'eager' : 'lazy', 'komi-hub-hero-art', !active, banner) +
          '<div class="komi-home-hero-content">' +
          (facts.length ? '<div class="hero-meta">' + facts.map(fact => '<span>' + fact + '</span>').join(' ') + '</div>' : '') +
          '<div class="komi-hub-title-wrap"><h2 class="komi-hub-title-text"><a href="' + route + '"' + (uk?.title?' data-komi-uk="'+escape(uk.title)+'"':'') + '>' + escape(anime.title) + '</a></h2></div>' +
          '<p class="komi-hub-description line-clamp-3"' + (ukDescription?' data-komi-uk="'+escape(ukDescription)+'"':'') + (description ? '' : ' hidden') + '>' + escape(description) + '</p>' +
          '<div class="hero-buttons">' +
          (playable ? '<a class="komi-hub-play" href="' + route + '#player">' + playSvg + '<span>Смотреть</span></a>' : '') +
          '<a class="komi-hub-info" href="' + route + '"><span>Подробнее</span>' + homeIcon('info') + '</a>' +
          planButton(animeId, context.statuses?.[animeId]) +
          (playable ? '<a class="komi-hero-party" href="/?watch-party=1&amp;title=' + animeId + '" aria-label="Watch Party">' + homeIcon('tv') + '<span>Watch Party</span></a>' : '') +
          '</div></div></article>';
      }).join('') + '</div>' +
      '<div class="komi-home-hero-aside"><div id="komiHomePublicParty" class="komi-home-public-party" hidden></div>' +
      '<div id="komiHomeHeroResume" hidden></div></div>' +
      '<div class="komi-hub-carousel-controls" aria-label="Управление слайдером">' +
      (slideCount > 1 ? '<div class="komi-hero-pagination"><span class="komi-hero-counter" data-komi-hero-counter aria-hidden="true">' +
        String(index + 1).padStart(2, '0') + ' / ' + String(slideCount).padStart(2, '0') + '</span>' +
        '<div class="hero-dots" role="group" aria-label="Выбор слайда">' +
        Array.from({length:slideCount}, (_, i) =>
          '<button type="button" class="hero-dot' + (i === index ? ' active' : '') +
          '" aria-label="Показать слайд ' + (i + 1) + '" aria-pressed="' +
          (i === index ? 'true' : 'false') + '" data-komi-onclick="setSlide(' + i + ')"><span class="komi-hero-track" aria-hidden="true"><span class="komi-hero-meter"></span></span></button>'
        ).join('') + '</div></div>' : '') +
      '<div class="komi-hub-arrows">' +
      '<button type="button" class="komi-hero-pause" data-komi-hero-toggle aria-label="Приостановить слайдер" aria-pressed="false" title="Приостановить слайдер">' +
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path data-komi-hero-pause-icon d="M6 5h4v14H6zM14 5h4v14h-4z"/><path data-komi-hero-play-icon hidden d="M8 5v14l11-7z"/></svg></button>' +
      (slideCount > 1 ? '<button type="button" class="hero-slider-arrow hero-arrow-prev" aria-label="Предыдущий слайд" data-komi-onclick="changeSlide(-1)">' + heroChevron('left') + '</button>' +
        '<button type="button" class="hero-slider-arrow hero-arrow-next" aria-label="Следующий слайд" data-komi-onclick="changeSlide(1)">' + heroChevron('right') + '</button>' : '') + '</div>' +
      '</div></div></section>';
  }

  function unfinished(progress) {
    const time = Number(progress?.time), duration = Number(progress?.duration);
    const index = Number(progress?.index), season = Number(progress?.season);
    return Number.isFinite(time) && time > 0 && Number.isFinite(Number(progress?.updated)) &&
      Number.isSafeInteger(index) && index >= 0 && Number.isSafeInteger(season) && season > 0 &&
      (!Number.isFinite(duration) || duration <= 0 || time < duration - 5);
  }
  function canReturn(progress) {
    return unfinished(progress) ||
      (progress?.time === 0 && progress.duration === 0 && Number(progress.updated) > 0 &&
        Number.isInteger(progress.index) && progress.index >= 0 && Number.isInteger(progress.season) && progress.season >= 1);
  }
  function recentProgress(context, animeList, includeCompleted = false) {
    if (!context.currentUser && !Object.keys(context.guestProgress || {}).length) return [];
    const lookup = new Map(animeList.map(anime => [String(anime.id), anime]));
    const visible = (key,p) => !(Number(context.dismissed?.[key]) >= Number(p?.updated));
    const eligible = progress => includeCompleted
      ? progress && Number.isFinite(Number(progress.updated)) && Number(progress.updated) > 0
      : canReturn(progress);
    if (!context.currentUser?.authUserId) {
      if (context.currentUser) return [];
      return Object.entries(context.guestProgress || {})
        .filter(([key,p]) => /^[1-9]\d{0,11}$/.test(key) && visible(key,p) && eligible(p) &&
          (lookup.has(key) || typeof p.title === 'string' && p.title.trim()))
        .sort((a,b) => b[1].updated-a[1].updated).slice(0,includeCompleted ? 40 : 8)
        .map(([key,p]) => ({anime:lookup.get(key) || {id:key,title:p.title.slice(0,240),poster:p.poster},p}));
    }
    // During initial hydration the 150-card public preview cannot resolve the
    // owner's whole watch list. Show only the last COMPLETE verified snapshot,
    // never a misleading partial row which reorders a moment later.
    if (!context.resumeReady)
      return Array.isArray(context.resumePreview)
        ? context.resumePreview.filter(item => id(item?.anime) && visible(id(item.anime),item.p) && eligible(item?.p)).slice(0, 8) : [];
    const prefix = context.currentUser.username + '_';
    return Object.entries(context.progress || {})
      .filter(([key, progress]) => key.startsWith(prefix) && visible(key.slice(prefix.length),progress) && eligible(progress))
      .sort((a, b) => Number(b[1].updated) - Number(a[1].updated)).slice(0, includeCompleted ? 80 : 16)
      .map(([key, p]) => ({anime: lookup.get(key.slice(prefix.length)), p}))
      .filter(({anime}) => id(anime)).slice(0, includeCompleted ? 40 : 8);
  }
  function resumeEpisode(anime, progress) {
    const episodes = root.KomiPlayerCore?.seasonEpisodes(anime.episodes || [], Number(progress.season)) || [];
    const number = Number(progress.episodeNumber);
    const index = Number(progress.index);
    return (number > 0 ? episodes.find(item => root.KomiPlayerCore.episodeNumber(item) === number) : null) ||
      episodes.find(item => item.slots.includes(index));
  }
  const heroResumeMarkup = new WeakMap();
  function syncHeroResume(hero, item) {
    const slot = hero?.querySelector('#komiHomeHeroResume');
    if (!slot) return;
    const anime = item?.anime, progress = item?.p;
    const animeId = id(anime);
    let markup = '';
    if (animeId && canReturn(progress)) {
      const episode = resumeEpisode(anime, progress);
      const number = root.KomiPlayerCore?.episodeNumber(episode) || Number(progress.episodeNumber) || Number(progress.index) + 1;
      const photo = [anime.poster, anime.banner].find(url => typeof url === 'string' && /^(?:https:\/\/|\/[^/])/i.test(url));
      const pct = progress.duration > 0 ? Math.max(0, Math.min(100, Math.round(100 * progress.time / progress.duration))) : 0;
      markup = '<button type="button" class="komi-home-hero-resume" data-komi-onclick="resumeKomiAnime(\'' + animeId + '\')">' +
        '<img src="' + escape(photo || '/anime-artwork.svg') + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-komi-onerror="komiCardPosterFallback(this)">' +
        '<span class="komi-home-hero-resume-copy"><small>Продолжить просмотр</small><strong>' + escape(anime.title) +
        '</strong><span>Серия ' + number + '</span><progress aria-label="Прогресс просмотра" max="100" value="' + pct + '"></progress></span>' +
        homeIcon('play') + '</button>';
    }
    if (heroResumeMarkup.get(slot) === markup) return;
    heroResumeMarkup.set(slot,markup);
    slot.hidden = !markup;
    slot.innerHTML = markup;
  }
  function renderResume(context, history = false) {
    const items = !history && context.resumeItems || recentProgress(context, context.animeList || [], history);
    if (!items.length) return '';
    const cards = items.map(({anime,p}) => {
      const episode = resumeEpisode(anime, p);
      const number = root.KomiPlayerCore?.episodeNumber(episode) || Number(p.episodeNumber) || Number(p.index)+1;
      const still = root.KomiHomeReleases?.episodeStill(episode);
      const fallback = [anime.screenshots?.[0],anime.banner,anime.poster]
        .find(url => typeof url === 'string' && /^(?:https:\/\/|\/[^/])/i.test(url));
      const cover = !still && fallback === anime.poster ? root.komiHomePosterSource?.(anime) : null;
      const image = still || cover?.preferred || fallback || '/anime-artwork.svg';
      const backup = still ? fallback : cover?.direct;
      const seconds = Math.max(0,Math.floor(Number(p.time)||0));
      const clock = Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
      const completed = !unfinished(p) && p.duration > 0;
      const pct = completed ? 100 : p.duration > 0 ? Math.min(100,Math.round(100 * seconds/p.duration)) : 0;
      const card = '<button type="button" class="komi-journey-resume-card" data-komi-anime-id="' + id(anime) + '"' +
        ' data-komi-onclick="resumeKomiAnime(\'' + id(anime) + '\')">' +
        '<span class="komi-journey-resume-art"><img src="' + escape(image) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"' +
        (backup ? ' data-poster-direct="' + escape(backup) + '"' : '') +
        ' width="112" height="68" data-komi-onerror="komiCardPosterFallback(this)">' +
        '<span class="komi-resume-episode">Серия ' + number + '</span>' +
        '<span class="komi-resume-play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></span>' +
        (p.duration > 0 ? '<progress aria-label="Прогресс просмотра" max="100" value="' + pct + '"></progress>' : '') + '</span>' +
        '<strong>' + escape(anime.title) + '</strong><small>Сезон ' + Number(p.season) + ' · ' +
        (completed ? 'Просмотрено' : seconds ? 'Продолжить с ' + clock : 'Продолжить') + '</small></button>';
      if (history) return card;
      return '<div class="stream-resume-item">' + card +
        '<button type="button" class="stream-dismiss" aria-label="Скрыть из продолжения просмотра" data-dismiss-resume="' +
        id(anime) + '" data-progress-time="' + Number(p.updated) + '">' + homeIcon('x') + '</button></div>';
    });
    return '<section class="komi-home-shelf komi-feature-section komi-journey-resume">' +
      '<div class="komi-home-heading"><div><h2>' + (history ? 'История просмотра' : 'Продолжить просмотр') + '</h2><p class="komi-home-subtitle">Недавно открытые серии</p></div>' +
      (history || cards.length < 2 ? '' : railControls('home-resume-rail', 'Прокрутка продолжения просмотра')) +
      '</div><div class="komi-journey-resume-grid"' + (history ? '' : ' id="home-resume-rail"') + '>' + cards.join('') + '</div></section>';
  }

  const releaseDate = anime => /^(\d{4})-(\d{2})/.exec(String(anime.airedOn ?? anime.aired_on ?? anime.airDate ?? ''));
  const releaseYear = (anime, aired = releaseDate(anime)) => Number(anime.year) || Number(aired?.[1]);
  // Keep the ranked set bounded even for the full public catalogue. Prefer
  // the current year's release quarters, then score within a quarter. This
  // matches the candidate order available in the compact public feed.
  function popularTitles(animeList, now, excluded, limit = 12) {
    const currentYear = new Date(now).getFullYear(), best = [];
    const compare = (a,b) => b.current - a.current || b.season - a.season || b.score - a.score;
    for (const anime of animeList) {
      const key = shelfId(anime), rating = score(anime);
      if (!key || excluded?.has(key) || !(Number.isFinite(rating) && rating > 0 && rating <= 10)) continue;
      const aired = releaseDate(anime);
      const year = releaseYear(anime, aired);
      const current = Number(year === currentYear);
      const season = current && Number(aired?.[1]) === year && Number(aired?.[2]) >= 1 && Number(aired?.[2]) <= 12
        ? Math.ceil(Number(aired[2])/3) : 0;
      const candidate = {anime,key,score:rating,current,season};
      if (best.length === limit && !(compare(candidate,best[limit - 1]) < 0)) continue;
      const duplicate = best.findIndex(item => item.key === key);
      if (duplicate >= 0) {
        if (compare(candidate,best[duplicate]) >= 0) continue;
        best.splice(duplicate,1);
      }
      let at = best.length;
      while (at > 0 && compare(candidate,best[at-1]) < 0) at--;
      best.splice(at,0,candidate);
      if (best.length > limit) best.pop();
    }
    return best.map(item => item.anime);
  }

  function partitionPublicShelves(ranked, year) {
    const yearTiles = ranked.slice(7).filter(anime => releaseYear(anime) === year);
    // In a smaller dated catalogue, recommendations can otherwise consume
    // every current-year entry. Set aside a few of the remaining unique picks
    // without borrowing any title back from the fresh episodes shelf.
    if (!yearTiles.length) {
      const current = ranked.filter(anime => releaseYear(anime) === year);
      if (current.length > 1) yearTiles.push(...current.slice(-Math.max(1, Math.floor(current.length / 3))));
    }
    const yearIds = new Set(yearTiles.map(shelfId));
    return {recommendations:ranked.filter(anime => !yearIds.has(shelfId(anime))), yearTiles};
  }

  // Exact candidates for a public home feed. Keep eight extra ranked
  // candidates so recommendations can be recomputed if their fresh exclusions
  // expire. Preserve source order for equal-ranked titles across both shelves.
  function publicFeedCandidates(animeList, now) {
    const recent = root.KomiHomeReleases?.selectRecent(animeList, {now}) || [];
    const selected = new Set([...popularTitles(animeList, now, null, 20), ...recent.map(entry => entry.anime)]);
    return animeList.filter(anime => selected.has(anime));
  }

  // Public recommendations reuse the loaded catalog. No view counts are implied.
  let cachedPublicHome = null;
  // The cold bundle is useful for the daily hero, not for ranking the full
  // catalogue. A warm, complete public snapshot can paint its shelves early.
  // Once visible, keep public shelves for this visit. The fresh section can
  // fill from the complete catalog if a warm preview had no recent episodes.
  let publicShelf = null, retainedRecent = null;
  const homeCollections = [['all','Все аниме'],['recent','Свежие серии'],['short','На один вечер'],
    ['movies','Фильмы'],['best','Высокая оценка']];
  function quickFilters(context, animeList) {
    const genres = typeof context.genres === 'function' ? context.genres() : genreShelf(animeList);
    const collections = context.quickCollections || homeCollections;
    const selected = collections.some(([key]) => key === 'recent') ? 'recent' : 'all';
    const categories = collections.filter(([key]) => key !== 'evening12').map(([key, label]) =>
      '<button type="button" class="komi-home-filter-pill" aria-pressed="' + (key === selected) + '" ' +
      collectionAction(key) + '>' + escape(key === 'recent' ? 'Обновления' : label) + '</button>').join('');
    return '<section class="komi-home-genres-section komi-feature-section" id="komiHomeFilters" aria-labelledby="komiHomeFiltersTitle">' +
      '<aside class="komi-reserve-notice" aria-label="Доступность каталога">' +
      '<p>Основной каталог временно недоступен. В резервном каталоге можно искать аниме, но смотреть серии пока нельзя</p>' +
      '<a class="komi-home-catalog-link" href="/catalog">Весь каталог</a>' +
      '<a class="komi-reserve-link" href="/catalog-reserve/">Открыть резервный каталог</a>' +
      '</aside>' +
      '<div class="komi-home-filter-bar"><div class="komi-home-filter-scroll">' +
      '<div class="komi-home-heading"><h2 id="komiHomeFiltersTitle">Что посмотреть сегодня</h2></div>' +
      (categories ? '<div class="komi-home-filter-row" role="group" aria-label="Подборки каталога">' + categories + '</div>' : '') + '</div>' +
      (genres ? '<details class="komi-home-genre-menu"><summary aria-controls="komiHomeGenreOptions">' +
      'Жанры <span data-komi-home-genre-count hidden aria-label="Выбран 1 жанр">1</span></summary>' +
      '<div class="komi-home-genre-options" id="komiHomeGenreOptions">' + genres +
      '<button type="button" class="komi-home-genre-reset" data-komi-home-genre-reset disabled>Сбросить жанр</button>' +
      '</div></details>' : '') + '</div></section>';
  }
  function syncSelection(container, selected) {
    const action = "openKomiCollection('" + selected + "')";
    for (const button of container.querySelectorAll('#komiHomeFilters button.komi-home-filter-pill')) {
      button.setAttribute('aria-pressed', String(button.dataset.komiOnclick === action));
    }
  }
  function syncGenreSelection(container, genre) {
    const menu = container?.querySelector('.komi-home-genre-menu');
    if (!menu || menu.komiActiveGenre === genre) return;
    menu.komiActiveGenre = genre;
    let selected = false;
    for (const link of menu.querySelectorAll('a[data-komi-mood-genre]')) {
      if (link.dataset.komiMoodGenre === genre) {
        link.setAttribute('aria-current','true');
        selected = true;
      } else link.removeAttribute('aria-current');
    }
    menu.querySelector('[data-komi-home-genre-count]').hidden = !selected;
    menu.querySelector('[data-komi-home-genre-reset]').disabled = !selected;
  }
  // Let the native disclosure handle activation and keyboard tab order. These
  // listeners add conventional dismiss behavior without affecting native links.
  root.document?.addEventListener?.('click', event => {
    const menu = root.document.querySelector('.komi-home-genre-menu[open]');
    if (menu && !menu.contains(event.target)) menu.open = false;
  });
  root.document?.addEventListener?.('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const menu = root.document.querySelector('.komi-home-genre-menu[open]');
    if (!menu) return;
    menu.open = false;
    if (menu.contains(event.target)) {
      event.preventDefault();
      menu.querySelector('summary')?.focus({preventScroll:true});
    }
  });
  function guestBenefits() {
    const benefits = [
      ['bookmark','Списки на всех устройствах','Начни на ноутбуке и продолжи с того же места на телефоне.'],
      ['users','Watch Party с друзьями','Создай комнату и смотри серии вместе с друзьями.'],
      ['coins','Награды AniCoin','Копи монеты за активность и выбирай оформление профиля.']
    ];
    return '<section class="stream-benefits"><div class="komi-home-heading"><div><h2>Твой KomiAnime</h2>' +
      '<p class="komi-home-subtitle">Войди, чтобы сохранить свои подборки и смотреть вместе</p></div>' +
      '<button data-komi-click="friends-login">Войти</button></div><div class="stream-perks">' +
      benefits.map(([icon,title,copy])=>'<article>'+homeIcon(icon)+'<strong>'+title+'</strong><p>'+copy+'</p></article>').join('') +
      '</div></section>';
  }
  function render(context) {
    const source = Array.isArray(context.animeList) ? context.animeList : [];
    const animeList = source.filter(Boolean);
    if (!animeList.length) return '<section class="komi-home-empty">Аниме в каталоге пока нет.</section>';
    const daily = root.KomiHeroDaily?.lineup(animeList, Array.isArray(root.KomiHomeSeed) ? root.KomiHomeSeed : []);
    const usesDaily = daily?.length >= 2;
    const revision = Number(context.catalogRevision) || 0;
    if (!cachedPublicHome || cachedPublicHome.source !== source ||
        cachedPublicHome.revision !== revision || cachedPublicHome.length !== source.length) {
      cachedPublicHome = {source, revision, length:source.length, slider:null, recent:null, recommendations:null};
    }
    // The daily lineup already selects the hero. Sort the full catalog only
    // when that lineup is unavailable, including after an earlier daily render.
    if (!usesDaily && cachedPublicHome.slider === null) {
      cachedPublicHome.slider = typeof root.KomiHomeSnapshot?.featured === 'function'
        ? root.KomiHomeSnapshot.featured(animeList, context.year)
        : animeList.map(anime => ({
            anime, score:score(anime), year:context.year(anime), count:count(anime)
          })).filter(item => /^https:\/\//i.test(item.anime.poster || '') && item.score >= 7 && item.count > 0)
          .sort((a,b) => Number(b.year) - Number(a.year) || b.score - a.score)
          .slice(0,5).map(item => item.anime);
    }
    const {slider} = cachedPublicHome;
    const lineup = usesDaily ? daily : slider;
    const winter = root.document?.documentElement?.classList?.contains('komi-winter');
    const releases = root.KomiHomeReleases;
    const makeRecent = () => {
      const entries = releases?.selectRecent(animeList, context) || [];
      return {entries, markup:releases?.renderRecent({...context, railControls}, entries) || ''};
    };
    if (context.freezePublic && context.publicReady && (context.scheduleReady || !retainedRecent?.markup)) {
      retainedRecent = (cachedPublicHome.recent ??= makeRecent());
    }
    const recent = context.freezePublic ? retainedRecent : (cachedPublicHome.recent ??= makeRecent());
    // Use the very entries we rendered (not a separate guess at the visible
    // cards). All fresh IDs are excluded so scrolling can't reveal duplicates.
    const recentIds = new Set(recent?.entries.map(entry => shelfId(entry.anime)));
    const makePublicShelves = () => {
      const now = Number.isFinite(context.now) ? context.now : Date.now();
      const year = new Date(now).getFullYear();
      const tiles = popularTitles(animeList, now, recentIds);
      const {recommendations,yearTiles} = partitionPublicShelves(tiles, year);
      const renderCard = anime => context.renderCard(anime, {variant:'discovery'});
      const yearLink = '<a class="komi-home-all" href="/catalog?year=' + year + '">Смотреть все</a>';
      const yearShelf = shelf('Аниме ' + year, 'Сериалы и фильмы этого года', yearTiles, null, renderCard, 'komi-home-current-year', 'home-current-year',
        yearLink + (context.staticPublic ? '' : railControls('home-current-year-rail', 'Прокрутка аниме по году')), context.staticPublic === true);
      const markup = shelf('Новинки и продолжения', 'Главные премьеры текущего сезона', recommendations, context.staticPublic ? null : 'all',
        renderCard, 'komi-home-popular', 'home-recommendations',
        context.staticPublic ? '<a class="komi-home-all" href="/catalog">Смотреть все</a>' :
          railControls('home-recommendations-rail', 'Прокрутка рекомендаций'), context.staticPublic === true) +
        (yearShelf || '<section id="home-current-year" class="komi-home-current-year komi-feature-section">' +
          '<a class="komi-home-all" href="/catalog?year=' + year + '">Аниме ' + year + '</a></section>');
      const used = new Set([...recentIds,...tiles.map(shelfId)]);
      const short = animeList.filter(item => {
        const key = shelfId(item);
        if (!key || used.has(key) || !context.matchesSelection?.(item,'short')) return false;
        used.add(key);
        return true;
      }).sort((a,b)=>score(b)-score(a)).slice(0,12);
      const evening = shelf('На один вечер','Короткие сериалы до 13 серий с высокой оценкой',
        short,'short',renderCard,'stream-evening','home-evening',railControls('home-evening-rail','Прокрутка коротких сериалов'));
      return {markup,evening,ids:tiles.concat(short).map(shelfId)};
    };
    // Keep the initial shelf unless newly arriving episode data actually duplicates it.
    if (context.freezePublic && context.publicReady && (!publicShelf ||
        publicShelf.ids.some(id=>recentIds.has(id)))) {
      publicShelf = makePublicShelves();
    }
    const recentShelf = context.freezePublic ? recent?.markup ||
      (releases?.renderRecent({reserveRecent:true,recentReady:(context.recentReady ?? context.scheduleReady)===true,recentFailed:context.catalogFailed===true}) || '')
      : recent.markup;
    let firstShelf = recentShelf;
    if (context.selection && context.selection !== 'recent') {
      const key = context.selection;
      const picks = animeList.filter(item => context.matchesSelection(item,key))
        .sort((a,b) => score(b)-score(a)).slice(0,12);
      firstShelf = shelf(key === 'short' ? 'На один вечер' : 'Выбор на сегодня', key === 'short' ? 'Короткие сериалы до 13 серий с высокой оценкой' : 'Аниме по выбранному фильтру', picks, key,
        anime => context.renderCard(anime,{variant:'discovery'}), 'komi-home-selection', 'today-picks', '', true) ||
        '<section class="komi-home-shelf" role="status">' +
        (context.recentReady ? 'В подборке пока нет тайтлов.' : 'Загружаем подборку…') + '</section>';
    }
    const publicSections = context.freezePublic ? publicShelf : (cachedPublicHome.recommendations ??= makePublicShelves());
    const publicShelves = publicSections?.markup || '<section class="komi-home-shelf komi-feature-section" aria-busy="true">' +
      '<div class="komi-home-heading"><div><h2>Рекомендуем</h2>' +
      '<p class="komi-home-subtitle" role="status">Загружаем подборки…</p></div>' +
      '<a class="komi-home-all" href="/catalog">Открыть каталог</a></div>' +
      '<div class="komi-home-rail komi-home-rail-pending" data-komi-public-placeholder aria-hidden="true"></div></section>';
    return '<div class="komi-home-discovery komi-home-storefront">' +
      '<h1 class="komi-a11y-text">KomiAnime — смотреть аниме онлайн</h1>' +
      hero(lineup, context) +
      (cachedPublicHome.filters ??= quickFilters(context, animeList)) +
      renderResume({...context, animeList}) +
      firstShelf +
      (winter ? shelf('Зимняя подборка', winterPicks.length + ' аниме для длинных зимних вечеров', winterPicks, null,
        anime => context.renderCard(anime, {variant:'discovery'}), 'komi-home-winter', winterShelfId, railControls(winterRailId, 'Прокрутка зимней подборки')) : '') +
      publicShelves +
      (context.selection === 'short' ? '' : publicSections?.evening || '') +
      (cachedPublicHome.moods ??= root.KomiGenreMoods?.render?.({animeList,artwork:context.artwork,navigation:true}) || '') +
      (context.scheduleReady !== false ? root.KomiHomeReleases?.renderUpcoming(context.scheduleAnimeList ? {...context,animeList:context.scheduleAnimeList} : context) || '' : '') +
      (context.guest ? guestBenefits() : '') +
      '<footer class="komi-home-browse-footer"><a class="komi-home-catalog-link" href="/catalog">Весь каталог</a></footer>' +
      '</div>';
  }
  // Keep equal sections mounted through catalog/session refreshes. Parsing into
  // a template is inert; images and observers only start for genuinely new DOM.
  const sectionMarkup = new WeakMap();
  function adoptBootHero(container, renderedHero, owner) {
    const current = container.querySelector(':scope > .komi-home-discovery');
    const existing = current?.querySelector('.komi-home-hero');
    const daily = root.KomiHeroDaily;
    const boot = current?.hasAttribute('data-komi-boot-preview');
    if (!existing || !renderedHero || !daily ||
        (!boot && !existing.querySelector('.hero-slide.active[data-komi-daily-art]'))) return false;
    const before = [...existing.querySelectorAll('.hero-slide')];
    const after = [...renderedHero.querySelectorAll('.hero-slide')];
    const identity = slide => slide.dataset.komiAnimeId || slide.dataset.komiPromo;
    if (before.length !== after.length || before.some((slide, index) =>
      identity(slide) !== identity(after[index]))) return false;
    const activeIndex = before.findIndex(slide=>slide.classList.contains('active'));
    if (activeIndex < 0 || !after[activeIndex].classList.contains('active')) return false;
    const activeImage = before[activeIndex].querySelector('.komi-hub-hero-art');
    const expected = after[activeIndex].querySelector('.komi-hub-hero-art')?.getAttribute('src');
    if (!activeImage || activeImage.getAttribute('src') !== expected) return false;
    // patch() keys parsed sections by browser serialization (for example,
    // inert becomes inert=""). Register the same representation before moving
    // the canonical content, rather than the renderer's raw HTML string.
    const canonicalMarkup = renderedHero.outerHTML;
    // Upgrade text and account actions in place: moving the decoded artwork
    // into a new section would create a second, late largest-contentful paint.
    const focused = existing.contains(document.activeElement) ? document.activeElement : null;
    const focusedHref = focused?.closest('a')?.getAttribute('href');
    const focusedAction = focused?.closest('button')?.getAttribute('data-komi-onclick');
    const attributes = (target, source, preserve = []) => {
      for (const attribute of [...target.attributes])
        if (!preserve.includes(attribute.name) && !source.hasAttribute(attribute.name)) target.removeAttribute(attribute.name);
      for (const attribute of source.attributes)
        if (!preserve.includes(attribute.name) && target.getAttribute(attribute.name) !== attribute.value)
          target.setAttribute(attribute.name, attribute.value);
    };
    before.forEach((slide, index) => {
      const next = after[index];
      const image = slide.querySelector('.komi-hub-hero-art');
      // Do not send the matching SSR image back to opacity zero during handoff.
      const visible = index === activeIndex && slide.classList.contains('komi-art-ready');
      const ready = image && daily.imageIsReal(image);
      if ((ready || visible) && boot) next.classList.add('komi-art-ready');
      attributes(slide, next, boot ? [] : ['class']);
      if (ready && !boot) slide.classList.add('komi-art-ready');
      const content = slide.querySelector('.komi-home-hero-content');
      const nextContent = next.querySelector('.komi-home-hero-content');
      if (content && nextContent && !content.isEqualNode(nextContent)) content.replaceWith(nextContent);
      const nextImage = next.querySelector('.komi-hub-hero-art');
      if (image && nextImage) {
        const imageSource = node => node.dataset.komiHeroDeferredSrc || node.getAttribute('src');
        attributes(image, nextImage, (ready || imageSource(image) === imageSource(nextImage))
          ? ['src','loading','fetchpriority','decoding','data-komi-hero-deferred-src'] : []);
      }
    });
    const controls = existing.querySelector('.komi-hub-carousel-controls');
    const nextControls = renderedHero.querySelector('.komi-hub-carousel-controls');
    // Once live, keep the carousel's direct event bindings and pause clock too.
    if (current.hasAttribute('data-komi-boot-preview') && controls && nextControls)
      controls.replaceWith(nextControls);
    existing.dataset.komiOwner = owner;
    current.dataset.komiHomeOwner = owner;
    delete current.dataset.komiBootPreview;
    sectionMarkup.set(existing, canonicalMarkup);
    if (focusedHref) [...existing.querySelectorAll('a')]
      .find(link => link.getAttribute('href') === focusedHref)?.focus({preventScroll:true});
    else if (focusedAction && !focused?.isConnected) [...existing.querySelectorAll('button[data-komi-onclick]')]
      .find(button => button.getAttribute('data-komi-onclick') === focusedAction)?.focus({preventScroll:true});
    return true;
  }
  function visibleShelfAnchor(current, candidates, knownScrollY) {
    const view = current.ownerDocument.defaultView;
    // Leave people at the hero in place so the new shelf is easy to discover.
    if (!view || (knownScrollY ?? view.scrollY) <= 0) return;
    const anchorLine = Math.min(160, view.innerHeight / 4);
    for (const node of candidates) {
      if (node.parentElement !== current) continue;
      const {top, bottom} = node.getBoundingClientRect();
      if (top <= anchorLine && bottom > 0) return {node, top, view};
    }
  }
  function beforeFreshShelf(container, markup, initialScrollY) {
    if (!markup.includes('id="komiHomeRecentTitle"') || markup.includes('data-komi-fresh-placeholder')) return;
    const current = container.querySelector(':scope > .komi-home-discovery');
    if (!current || current.querySelector(':scope > .komi-home-updated:not([data-komi-fresh-placeholder])')) return;
    // null says the preflight ran and no viewport correction is needed.
    if (initialScrollY !== undefined && initialScrollY <= 0) return null;
    // The app can also update the hero during this render. Capture the public
    // shelf the reader is looking at before either mutation changes its offset.
    return visibleShelfAnchor(current, [...current.children].filter(node =>
      node.matches('.komi-home-winter, .komi-home-popular, .komi-home-current-year, .komi-home-genres-section, .komi-home-upcoming, .komi-home-browse-footer')), initialScrollY) ?? null;
  }
  function keepViewportOnFreshShelf(current, desired, before) {
    if (before === null) return;
    const recentIndex = desired.findIndex(node => node.matches('.komi-home-updated:not([data-komi-fresh-placeholder])'));
    if (recentIndex < 0 || current.querySelector(':scope > .komi-home-updated:not([data-komi-fresh-placeholder])')) return;
    const following = desired.slice(recentIndex + 1);
    const anchor = before && following.includes(before.node) ? before : visibleShelfAnchor(current, following);
    if (!anchor) return;
    return () => {
      if (!anchor.node.isConnected) return;
      // If the browser anchored the viewport natively the delta is zero.
      const shift = anchor.node.getBoundingClientRect().top - anchor.top;
      if (Math.abs(shift) >= 1) anchor.view.scrollBy({top:shift,behavior:'instant'});
    };
  }
  function patch(container, markup, owner, {retainPublic = false, beforeFresh, preparedHome, retainedHero} = {}) {
    let next = preparedHome;
    if (!next) {
      const template = document.createElement('template');
      template.innerHTML = markup;
      next = template.content.firstElementChild;
    }
    const current = container.querySelector(':scope > .komi-home-discovery');
    if (!next || !next.classList.contains('komi-home-discovery')) {
      container.innerHTML = markup;
      return;
    }
    const ownerChanged = current?.dataset.komiHomeOwner !== owner;
    const prepared = Array.from(next.children).flatMap(node => {
      if (!ownerChanged && retainedHero?.parentNode === current && node.matches('.komi-home-hero')) {
        return [{node:retainedHero,retained:true}];
      }
      if (current && node.querySelector('[data-komi-public-placeholder]')) {
        const shelves = [...current.children].filter(section =>
          section.matches('#home-recommendations, #home-current-year') && section.querySelector('a.komi-seo-card'));
        if (shelves.length) return shelves.map(shelf => ({node:shelf,html:shelf.outerHTML}));
      }
      return [{node,html:node.outerHTML}];
    });
    if (!current || (ownerChanged && !retainPublic)) {
      next.dataset.komiHomeOwner = owner;
      for (const item of prepared) sectionMarkup.set(item.node,item.html);
      container.replaceChildren(next);
      return;
    }
    current.dataset.komiHomeOwner = owner;
    const available = new Map();
    for (const node of current.children) {
      // Only these explicitly public sections may survive an auth transition.
      // Everything private, including future sections, is excluded by default.
      if (ownerChanged && !node.matches('.komi-home-winter, .komi-home-popular, .komi-home-current-year, .komi-home-genres-section, .komi-home-updated, .komi-home-upcoming, .komi-home-browse-footer')) continue;
      // The shared SSR filter bar may already be open when app-main hydrates.
      // Compare its original closed markup while keeping the live DOM/focus.
      let html = sectionMarkup.get(node);
      if (!html && node.id === 'komiHomeFilters') {
        const closed = node.cloneNode(true);
        closed.querySelector('details')?.removeAttribute('open');
        html = closed.outerHTML;
      }
      if (!html) continue;
      if (!available.has(html)) available.set(html,[]);
      available.get(html).push(node);
    }
    const desired = prepared.map(item => {
      if (item.retained) return item.node;
      let existing = available.get(item.html)?.shift();
      if (!existing && item.node.id === winterShelfId && root.komiHydrateWinterPosters) {
        const shelf=current.querySelector('#' + winterShelfId);
        const rail=shelf?.querySelector('#' + winterRailId);
        const template=item.node.querySelector('template[data-komi-lazy-shelf]');
        if (rail && !rail.classList.contains('komi-home-rail-pending') && template &&
            root.komiHydrateWinterPosters(rail,template.content)) {
          const heading=shelf.querySelector('.komi-home-heading');
          const nextHeading=item.node.querySelector('.komi-home-heading');
          if (heading && nextHeading && !heading.isEqualNode(nextHeading)) {
            const title=heading.querySelector('h2'), subtitle=heading.querySelector('.komi-home-subtitle');
            if (title) title.textContent=nextHeading.querySelector('h2')?.textContent ?? '';
            if (subtitle) subtitle.textContent=nextHeading.querySelector('.komi-home-subtitle')?.textContent ?? '';
          }
          existing=shelf;
        }
      }
      const node = existing || item.node;
      sectionMarkup.set(node,item.html);
      return node;
    });
    const resumeIndex = desired.findIndex(node => node.matches('.komi-journey-resume'));
    const hadResume = current.querySelector(':scope > .komi-journey-resume');
    const resumeAnchor = Boolean(hadResume) !== (resumeIndex >= 0)
      ? visibleShelfAnchor(current,desired.filter(node => node.matches('.komi-home-shelf, .komi-home-upcoming, .komi-home-browse-footer')))
      : null;
    const keepViewport = keepViewportOnFreshShelf(current, desired, beforeFresh) || (resumeAnchor && (() => {
      if (!resumeAnchor.node.isConnected) return;
      const shift = resumeAnchor.node.getBoundingClientRect().top - resumeAnchor.top;
      if (Math.abs(shift) >= 1) resumeAnchor.view.scrollBy({top:shift,behavior:'instant'});
    }));
    const keep = new Set(desired);
    for (const node of [...current.children]) {
      if (!keep.has(node)) node.remove();
    }
    for (let index=0;index<desired.length;index++) {
      const node=desired[index];
      const at=current.children[index]||null;
      if (node!==at) current.insertBefore(node,at);
    }
    keepViewport?.();
  }
  function retainSection(next, existing) {
    if (!next || !existing || next === existing) return;
    const html = sectionMarkup.get(next);
    if (html) sectionMarkup.set(existing,html);
    next.replaceWith(existing);
  }
  // Explicit viewport loading avoids Chromium's large native lazy-image
  // lookahead competing with the hero for mobile bandwidth.
  let viewportObserver = null, shelfObserver = null;
  const pendingViewport = new Set();
  let winterRouteActive = true;
  function isWinterNode(node) { return Boolean(node?.closest?.('#'+winterShelfId)); }
  function setWinterRouteActive(active) {
    if (winterRouteActive === active) return;
    winterRouteActive = active;
    if (!active) {
      for (const node of pendingViewport) if (isWinterNode(node)) forgetViewport(node);
      root.komiCancelWinterPosters?.();
    } else {
      const shelf = root.document?.getElementById(winterShelfId);
      if (shelf) observeViewport(shelf);
    }
  }
  const mountedRails = new WeakSet();
  const railButtonsVisible = root.matchMedia?.('(min-width: 768px)');
  function updateRail(rail) {
    // Mobile uses native scroll snapping. Its hidden arrows need no layout reads.
    if (railButtonsVisible?.matches === false) return;
    const [back, forward] = rail.parentElement?.querySelectorAll('[data-komi-rail-scroll]') || [];
    back?.setAttribute('aria-disabled', String(rail.scrollLeft <= 1));
    forward?.setAttribute('aria-disabled', String(rail.scrollLeft >= rail.scrollWidth - rail.clientWidth - 1));
  }
  function mountRail(rail) {
    if (mountedRails.has(rail)) return;
    mountedRails.add(rail);
    for (const button of rail.parentElement.querySelectorAll('[data-komi-rail-scroll]')) {
      button.addEventListener('click', () => {
        if (button.getAttribute('aria-disabled') === 'true') return;
        const [firstCard, secondCard] = rail.children;
        if (!secondCard) return;
        const stride = secondCard.getBoundingClientRect().left - firstCard.getBoundingClientRect().left;
        if (stride <= 0) return;
        const distance = Math.max(1, Math.floor(rail.clientWidth / stride)) * stride;
        const direction = button.dataset.komiRailScroll === 'left' ? -1 : 1;
        const reduceMotion = root.matchMedia('(prefers-reduced-motion: reduce)').matches;
        rail.scrollBy({left: direction * distance, behavior: reduceMotion ? 'instant' : 'smooth'});
      });
    }
    rail.addEventListener('scroll', () => updateRail(rail), { passive: true });
    updateRail(rail);
  }
  if (typeof root.addEventListener === 'function') root.addEventListener('resize', () => {
    for (const button of root.document.querySelectorAll('[data-komi-rail-scroll="right"]')) {
      const rail = root.document.getElementById(button.getAttribute('aria-controls'));
      if (rail && mountedRails.has(rail)) updateRail(rail);
    }
  });
  function activate(node) {
    if (!winterRouteActive && isWinterNode(node)) return;
    if (node.matches('.komi-home-rail-pending')) {
      const template = node.querySelector('template[data-komi-lazy-shelf]');
      if (template) { node.append(template.content); template.remove(); }
      node.classList.remove('komi-home-rail-pending');
      node.removeAttribute('aria-busy');
      if (node.id) mountRail(node);
      // The rail is already approaching the viewport. Start the first two
      // card covers now instead of waiting for a second observer delivery.
      // The rest still load only as they approach the visible shelf.
      const firstPosters = [...node.querySelectorAll('.komi-discovery-poster img[data-komi-lazy-src]')].slice(0,2);
      firstPosters.forEach(activate);
      observeViewport(node);
    } else if (node.matches('img[data-komi-lazy-src]')) {
      const source=node.dataset.komiLazySrc;
      delete node.dataset.komiLazySrc;
      if (source) {
        if (root.komiActivateWinterPoster && node.closest('#' + winterRailId)) {
          node.fetchPriority='low';
          node.decoding='async';
          node.src=source;
          root.komiActivateWinterPoster(node);
        } else if (root.komiActivateVisiblePoster && (node.hasAttribute('data-komi-home-poster') || node.closest('#home-recommendations-rail'))) {
          // A legacy error handler and the generic image observer can settle
          // on the placeholder before the same-title origin has time to load.
          // Let the bounded catalog loader own this image once it is visible.
          node.removeAttribute('data-komi-onerror');
          node.loading='eager';
          node.src=source;
          root.komiActivateVisiblePoster(node);
        } else if (root.komiActivateVisiblePoster && node.hasAttribute('data-komi-release-poster')) {
          node.src=source;
          root.komiActivateVisiblePoster(node);
        } else {node.loading='eager';node.src=source;}
      }
    }
  }
  function forgetViewport(node) {
    pendingViewport.delete(node);
    viewportObserver?.unobserve(node);
    shelfObserver?.unobserve(node);
  }
  function observeViewport(container) {
    for (const node of pendingViewport) if (!node.isConnected) forgetViewport(node);
    if (typeof IntersectionObserver === 'function' && !viewportObserver) {
      const onVisible = entries => {
        for (const entry of entries) {
          if (!entry.target.isConnected) {forgetViewport(entry.target);continue;}
          if (entry.isIntersecting) {forgetViewport(entry.target);activate(entry.target);}
        }
      };
      // Keep poster lookahead for already mounted cards, but do not expand a
      // whole offscreen template rail just because it is within that margin.
      // Otherwise the shorter mobile Hero can pull an extra full set of cards
      // into the initial style/layout work while only fresh episodes are visible.
      viewportObserver=new IntersectionObserver(onVisible,{rootMargin:'200px 100px'});
      shelfObserver=new IntersectionObserver(onVisible);
    }
    for (const node of container.querySelectorAll('.komi-home-rail-pending:not([data-komi-public-placeholder]),img[data-komi-lazy-src]')) {
      if (pendingViewport.has(node) || (!winterRouteActive && isWinterNode(node))) continue;
      if (!viewportObserver) activate(node);
      else {
        pendingViewport.add(node);
        (node.matches('.komi-home-rail-pending') ? shelfObserver : viewportObserver).observe(node);
      }
    }
  }
  if (typeof root.addEventListener === 'function') root.addEventListener('beforeprint',()=>{
    const home=document.querySelector('.komi-home-discovery');
    if (home) for (const rail of home.querySelectorAll('.komi-home-rail-pending:not([data-komi-public-placeholder])')) {forgetViewport(rail);activate(rail);}
    if (home) for (const img of home.querySelectorAll('img[data-komi-lazy-src]')) {forgetViewport(img);activate(img);}
  });
  let initialWinterLink = root.location?.hash === '#' + winterShelfId;
  function afterRender(container, loadReleaseStill) {
    const resumeRail = container.querySelector('#home-resume-rail');
    if (resumeRail) mountRail(resumeRail);
    const recentRail = container.querySelector('#home-recent-rail');
    if (recentRail) {
      mountRail(recentRail);
      root.KomiHomeReleases?.mountRecentArtwork?.(recentRail,loadReleaseStill);
    }
    observeViewport(container);
    if (initialWinterLink) {
      initialWinterLink = false;
      if (root.location.hash === '#' + winterShelfId) container.querySelector('#' + winterShelfId)?.scrollIntoView();
    }
  }
  root.KomiHomeDiscovery = {publicFeedCandidates,render,patch,beforeFreshShelf,adoptBootHero,retainSection,afterRender,observeViewport,setWinterRouteActive,recentProgress,renderResume,resumeEpisode,unfinished,syncSelection,syncGenreSelection,syncHeroResume};
})(globalThis);
