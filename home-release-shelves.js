/* Home release shelves reuse the public catalogue and its existing schedule.
 * This module performs no requests and stores no account or playback data.
 * The bot writes lastEpisodeAddedAt/lastEpisodeNumber only for a newly added
 * playable source; public summaries must also be successfully synced. A
 * timestamp, a broadcast date or an episode count alone is not availability.
 */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g,
    ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const positive = value => /^[1-9][0-9]{0,4}$/.test(String(value ?? '')) ? Number(value) : null;
  const episodeNumber = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 && Number(value) <= 99999 ? Number(value) : null;
  const normalizeId = value => {
    const digits = String(value ?? '').trim().replace(/^0+/, '');
    return /^[1-9][0-9]{0,14}$/.test(digits) ? digits : '';
  };
  const animeId = anime => normalizeId(anime?.id ?? anime?.anime_id ?? anime?.shikimori_id ?? anime?.shikimoriId);
  const canonicalId = anime => normalizeId(anime?.shikimori_id) || normalizeId(anime?.shikimoriId) || animeId(anime);
  const time = value => {
    if (typeof value !== 'string' || !value.trim()) return NaN;
    return Date.parse(value);
  };
  function releaseTime(anime) {
    const added = time(anime?.lastEpisodeAddedAt);
    // A generic updated_at can be a metadata/poster edit; it isn't proof that
    // any episode was added. Use the episode timestamp in either data shape.
    return Number.isFinite(added) ? added : time(anime?.last_episode_at);
  }
  function currentTime(options) {
    return Number.isFinite(options?.now) ? options.now : Date.now();
  }
  function boundedLimit(options) {
    return Number.isInteger(options?.limit) ? Math.max(0, Math.min(12, options.limit)) : 8;
  }
  function distinct(entries) {
    const ids = new Set();
    return entries.filter(entry => {
      const key = canonicalId(entry.anime);
      if (ids.has(key)) return false;
      ids.add(key);
      return true;
    });
  }
  function episodeStill(episode) {
    return [episode?.still, episode?.preview, episode?.thumbnail, episode?.screenshot].find(url =>
      typeof url === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(url)) || '';
  }
  function selectRecent(animeList, options = {}) {
    const now = currentTime(options);
    const core = options.core || root.KomiPlayerCore;
    const entries = [];
    for (const anime of Array.isArray(animeList) ? animeList : []) {
      const id = animeId(anime);
      const date = releaseTime(anime);
      const number = positive(anime?.lastEpisodeNumber ?? anime?.last_episode_number ?? anime?.lastEpisode);
      if (!id || !number || !Number.isFinite(date) || date > now || now - date > 14 * DAY) continue;
      if(core?.isQuarantinedCvhAnime?.(id)) {
        const inventory=core.episodeInventory(anime,id);
        if (!inventory.mainCount && !inventory.extraCount) continue;
      }
      let season = null, still = '';
      const episodes = Array.isArray(anime.episodes) ? anime.episodes : [];
      // Loaded episode data is stronger evidence than the public summary.
      // If it contradicts the summary, omit the item instead of claiming a
      // missing episode is available. Do not infer a season from its number.
      if (episodes.length || anime.komiDetailsLoaded) {
        if (!core?.seasonEpisodes) continue;
        const matches = [];
        for (const value of new Set(episodes.map(episode => episodeNumber(episode?.season) || 1))) {
          for (const episode of core.seasonEpisodes(episodes, value)) {
            if ((core.episodeNumber ? core.episodeNumber(episode) : episodeNumber(episode.number)) === number && Object.keys(core.watchEpisodeSources?.(episode.sources,{animeId:id,season:value,number}) || episode.sources || {}).length)
              matches.push({season:value, episode});
          }
        }
        const declaredSeason = positive(anime.lastEpisodeSeason ?? anime.last_episode_season);
        const exact = declaredSeason ? matches.find(item => item.season === declaredSeason)
          : matches.length === 1 ? matches[0] : null;
        if (!matches.length || (declaredSeason && !exact)) continue;
        season = exact?.season || null;
        still = episodeStill(exact?.episode);
      } else {
        if (anime.syncStatus !== 'synced' || !(Number(anime.episodeCount) > 0)) continue;
        season = positive(anime.lastEpisodeSeason ?? anime.last_episode_season);
      }
      // If the summary does not know the season, the player resolves the
      // requested number against the title's full, playable episode data.
      const href = '/anime/' + id + '?' + (season ? 'season=' + season + '&' : '') + 'episode=' + number + '#player';
      entries.push({anime, id, number, season, date, href, still});
    }
    return distinct(entries.sort((a, b) => b.date - a.date)).slice(0, boundedLimit(options));
  }
  function upcomingEntries(animeList, options) {
    const now = currentTime(options);
    const end = now + 14 * DAY;
    const entries = [];
    for (const anime of Array.isArray(animeList) ? animeList : []) {
      const id = animeId(anime);
      if (!id) continue;
      const stored = time(anime.nextEpisodeAt || anime.next_episode_at || anime.nextEpisodeDate);
      const live = options.schedule?.get?.(Number(canonicalId(anime)));
      // A fresh result from the existing schedule loader takes precedence over
      // older catalogue metadata. Never manufacture a weekly repeat.
      const liveDate = Number(live?.at);
      const useLive = Number.isFinite(liveDate) && liveDate > now;
      const date = useLive ? liveDate : stored;
      if (!Number.isFinite(date) || date <= now || date > end) continue;
      const number = positive(useLive ? live.episode : anime.nextEpisodeNumber);
      entries.push({anime, id, number, date, href:'/anime/' + id});
    }
    return distinct(entries.sort((a, b) => a.date - b.date));
  }
  function selectUpcoming(animeList, options = {}) {
    return upcomingEntries(animeList, options).slice(0, boundedLimit(options));
  }
  function image(anime, context, directLoad = false) {
    const compact = typeof context.posterSource === 'function' ? context.posterSource(anime) : null;
    const candidate = compact?.preferred && compact.preferred !== '/anime-artwork.svg' ? compact.preferred : (typeof context.artwork === 'function'
      ? context.artwork({poster:anime.poster || anime.banner, banner:''}) : anime.poster || anime.banner);
    const valid = value => typeof value === 'string' && /^(?:https:\/\/[^\s"'<>]+|\/(?!\/)[^\s"'<>]*)$/i.test(value)
      && value !== '/anime-artwork.svg';
    const source = [candidate, anime.banner, anime.poster].find(valid) || '/anime-artwork.svg';
    const alternates = [...new Set([...(Array.isArray(compact?.alternates) ? compact.alternates : []), anime.banner])]
      .filter(value => value !== source && valid(value));
    const deferred = !directLoad && source !== '/anime-artwork.svg';
    return '<img class="komi-home-release-poster"' +
      (deferred ? ' data-komi-lazy-src="' + escape(source) + '"'
        : ' src="' + escape(source) + '"') +
      (source !== '/anime-artwork.svg' ? ' data-komi-release-poster' : ' data-komi-poster-state="fallback"') +
      (!directLoad ? ' data-komi-home-poster' : '') +
      (alternates.length ? ' data-poster-alternates="' + escape(JSON.stringify(alternates)) + '"' : '') +
      ' width="80" height="120" alt="" loading="lazy" decoding="async" fetchpriority="low"' +
      (typeof compact?.direct === 'string' && /^https:\/\//i.test(compact.direct) ? ' data-poster-direct="' + escape(compact.direct) + '"' : '') +
      (typeof compact?.original === 'string' && /^https:\/\//i.test(compact.original) ? ' data-poster-original="' + escape(compact.original) + '"' : '') +
      ' referrerpolicy="no-referrer">';
  }
  function cards(entries, context, upcoming, calendar = false) {
    // Reuse locale setup within this shelf; a new render picks up any change
    // to the viewer's local timezone rather than keeping a global formatter.
    const dayFormat = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'short'});
    const timeFormat = upcoming
      ? new Intl.DateTimeFormat('ru-RU', {hour:'2-digit', minute:'2-digit'}) : null;
    return '<ul class="' + (calendar ? 'komi-schedule-list' : 'komi-home-release-rail') + '">' + entries.map(entry => {
      const episode = entry.number ? (entry.season ? 'Сезон ' + entry.season + ' · ' : '') + 'Серия ' + entry.number
        : 'Следующая серия';
      const date = new Date(entry.date);
      const label = dayFormat.format(date) + (timeFormat ? ' · ' + timeFormat.format(date) : '');
      const poster = image(entry.anime, context, calendar);
      return '<li><a class="komi-home-release-card" href="' + entry.href + '" data-komi-anime-id="' + entry.id + '">' +
        (calendar ? poster : '<span class="komi-home-release-cover">' + poster + '</span>') +
        '<span class="komi-home-release-copy">' +
        '<time datetime="' + date.toISOString() + '">' +
          (upcoming ? '' : 'Добавлена ') + escape(label) + '</time>' +
        '<strong>' + escape(entry.anime.title) + '</strong><span>' + escape(episode) + '</span>' +
        '<small>' + (upcoming ? 'По расписанию' : 'Смотреть серию') + '</small></span></a></li>';
    }).join('') + '</ul>';
  }
  function recentCards(entries, context) {
    const dayFormat = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'short'});
    return '<ul class="komi-home-release-rail" id="home-recent-rail">' + entries.map(entry => {
      const anime = entry.anime;
      const date = new Date(entry.date);
      const label = (entry.season ? 'Сезон ' + entry.season + ' · ' : '') + 'Серия ' + entry.number;
      const name = escape(anime.title || anime.originalTitle || 'Без названия');
      const uk = root.KomiLocale?.media(anime).title;
      return '<li class="komi-editorial-card komi-episode-status-card" data-komi-anime-id="' + entry.id +
        '"><a class="komi-home-release-card" href="/anime/' + entry.id + '" data-komi-anime-id="' + entry.id + '" data-komi-release-art="' + escape(entry.still || '') + '">' +
        '<span class="komi-home-release-cover">' + image(anime,context) + '</span>' +
        '<span class="komi-home-release-copy"><strong' + (uk ? ' data-komi-uk="' + escape(uk) + '"' : '') + '>' + name + '</strong>' +
        '<span class="komi-home-release-episode">' + label + '</span>' +
        '<time datetime="' + date.toISOString() + '">Добавлена ' + escape(dayFormat.format(date)) + '</time></span></a>' +
        '<div class="komi-release-actions"><div data-komi-card-panel><a class="komi-release-watch" href="' + escape(entry.href) +
        '" aria-label="Смотреть ' + name + ' · ' + label + '"><svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M6 4v16l14-8z"/></svg></a></div></div></li>';
    }).join('') + '</ul>';
  }

  // Keep the portrait until the frame has decoded and its dimensions are
  // known. A failed or wrongly tagged portrait keeps the original card.
  async function showRecentStill(card, url) {
    if (!url || !card.isConnected) return;
    const image = new root.Image();
    const resumePoster = card.querySelector('.komi-journey-resume-art img');
    image.className = resumePoster ? 'komi-resume-still' : 'komi-home-release-still';
    image.alt = '';
    image.width = 480;
    image.height = 270;
    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.referrerPolicy = 'no-referrer';
    image.src = url;
    try { await image.decode(); } catch { return; }
    if (!card.isConnected || image.naturalWidth / image.naturalHeight < 1.4) return;
    if (resumePoster) resumePoster.replaceWith(image);
    else {
      card.querySelector('.komi-home-release-cover')?.replaceChildren(image);
      card.classList.add('komi-home-release-has-still');
    }
  }
  const queuedArtwork = new WeakSet();
  let artworkObserver;
  function mountRecentArtwork(rail, loadStill) {
    function load(card) {
      const direct = card.dataset.komiReleaseArt;
      const connection = root.navigator?.connection;
      if (!card.isConnected || connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || '')) return;
      if (direct) { void showRecentStill(card, direct); return; }
      if (!loadStill) return;
      // Detail lookups share the title's existing request queue. Start
      // after first paint and only for cards inside the visible rail.
      const start = async () => {
        if (!card.isConnected) return;
        try { await showRecentStill(card, await loadStill(card)); } catch {}
      };
      if (typeof root.requestIdleCallback === 'function') root.requestIdleCallback(start, {timeout:3000});
      else root.setTimeout(start, 0);
    }
    artworkObserver ||= typeof root.IntersectionObserver === 'function'
      ? new root.IntersectionObserver(entries => {
        for (const {target, isIntersecting} of entries) {
          if (!isIntersecting && target.isConnected) continue;
          artworkObserver.unobserve(target);
          if (isIntersecting) load(target);
        }
      }) : null;
    for (const card of rail.querySelectorAll('[data-komi-release-art]')) {
      if (queuedArtwork.has(card)) continue;
      queuedArtwork.add(card);
      if (artworkObserver) artworkObserver.observe(card);
      else if (card.dataset.komiReleaseArt) load(card);
    }
  }
  function renderRecent(context = {}, entries = selectRecent(context.animeList, context)) {
    if (!entries.length && !context.reserveRecent) return '';
    const settled = context.recentReady || context.recentFailed ? ' data-komi-recent-settled' : '';
    const status = context.recentFailed ? 'Не удалось обновить список серий.' :
      context.recentReady ? 'Недавно добавленных серий пока нет.' : 'Проверяем новые серии…';
    const rail = entries.length ? recentCards(entries, context) :
      '<div class="komi-home-release-rail komi-home-release-state" role="status"' + settled + '><p>' + status + '</p></div>';
    return '<section class="komi-home-shelf komi-feature-section komi-home-updated" aria-labelledby="komiHomeRecentTitle"' +
      (entries.length ? '' : ' data-komi-fresh-placeholder') + '>' +
      '<div class="komi-home-heading"><div><h2 id="komiHomeRecentTitle">Свежие серии</h2><p class="komi-home-subtitle">Только что вышли у популярных онгоингов</p></div>' +
      '<div class="komi-home-release-actions"><a class="komi-home-all stream-calendar" href="/schedule" aria-label="Календарь серий">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><use href="/assets/navigation-icons.svg#calendar-days"/></svg>Календарь</a>' +
      '<a class="komi-home-all" href="/catalog?collection=recent&amp;sort=updated">Все обновления <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="/assets/navigation-icons.svg#arrow-right"/></svg></a></div>' +
      (entries.length && context.railControls ? context.railControls('home-recent-rail', 'Прокрутка свежих серий') : '') + '</div>' +
      rail + '</section>';
  }
  function renderUpcoming(context = {}) {
    const dates = scheduleDays(currentTime(context));
    const days = dates.map(localDayKey);
    const daySet = new Set(days);
    const weekEntries = [];
    for (const entry of upcomingEntries(context.animeList, context)) {
      const day = localDayKey(new Date(entry.date));
      if (daySet.has(day)) weekEntries.push({entry, day});
    }
    // An empty string is an explicit "Все" selection, not the initial state.
    const choice = context.selectedDay === '' || weekEntries.some(({day}) => day === context.selectedDay) ? context.selectedDay : undefined;
    const selected = choice ?? weekEntries[0]?.day ?? '';
    const choiceAttribute = choice === undefined ? '' : ' data-selected-day="' + choice + '"';

    if (!weekEntries.length && !context.scheduleLoading && !context.scheduleError) return '';
    if (!weekEntries.length) {
      const status = context.scheduleLoading ? 'Загружаем расписание…' :
        context.scheduleError ? 'Не удалось обновить расписание.' : 'Расписание ближайших серий обновляется автоматически';
      const retry = context.scheduleLoading || context.scheduleError
        ? '<button type="button" class="komi-home-all komi-home-schedule-refresh" data-komi-onclick="loadKomiEpisodeSchedule(true)"' +
          (context.scheduleLoading ? ' disabled aria-busy="true"' : '') + ' aria-label="Обновить расписание">Обновить</button>' : '';
      return '<section id="komiHomeUpcoming" class="komi-feature-section komi-home-upcoming komi-home-calendar-notice" tabindex="-1"' + choiceAttribute +
        ' aria-labelledby="komiHomeUpcomingTitle"><h2 class="komi-home-calendar-notice-title" id="komiHomeUpcomingTitle">Календарь серий</h2>' +
        '<p role="status">' + status + '</p>' + retry + '</section>';
    }
    const weekday = new Intl.DateTimeFormat('ru-RU', {weekday:'short'});
    const dateLabel = new Intl.DateTimeFormat('ru-RU', {weekday:'long', day:'numeric', month:'long'});
    const availableDays = new Set(weekEntries.map(({day}) => day));
    const buttons = '<button type="button" data-home-schedule-day="" aria-pressed="' + !selected + '">Все</button>' +
      dates.map((date, index) => '<button type="button" data-home-schedule-day="' + days[index] + '" aria-label="' +
        escape(dateLabel.format(date)) + '" aria-pressed="' + (selected === days[index]) + '"' + (availableDays.has(days[index]) ? '' : ' disabled') + '>' +
        escape(weekday.format(date)) + '</button>').join('');
    const entries = [];
    const limit = boundedLimit(context);
    for (const {entry,day} of weekEntries) {
      if (entries.length >= limit) break;
      if (!selected || day === selected) entries.push(entry);
    }
    const refresh = '<button type="button" class="komi-home-all komi-home-schedule-refresh" data-komi-onclick="loadKomiEpisodeSchedule(true)"' +
      (context.scheduleLoading ? ' disabled aria-busy="true"' : '') +
      '><svg viewBox="0 0 24 24" aria-hidden="true"><use href="/assets/navigation-icons.svg#refresh-cw"/></svg>Обновить расписание</button>';
    const status = context.scheduleLoading ? 'Загружаем расписание…' : context.scheduleError ?
      'Не удалось обновить расписание. Попробуйте ещё раз.' :
      selected ? 'На выбранный день пока нет подтверждённых дат.' : 'На ближайшую неделю пока нет подтверждённых дат.';
    const content = entries.length ? cards(entries, context, true) :
      '<div class="komi-home-calendar-empty"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="/assets/navigation-icons.svg#calendar-days"/></svg>' +
      '<p role="status">' + status + '</p>' + refresh + '</div>';
    return '<section id="komiHomeUpcoming" class="komi-home-shelf komi-feature-section komi-home-upcoming" aria-labelledby="komiHomeUpcomingTitle"' + choiceAttribute + '>' +
      '<div class="komi-home-heading"><div><h2 id="komiHomeUpcomingTitle">Календарь серий</h2>' +
      '<p class="komi-home-subtitle">По расписанию. Озвучка может появиться позже. Время местное.</p></div>' +
      (entries.length ? refresh : '') + '</div>' +
      '<div class="komi-home-calendar-days" role="group" aria-label="День эфира">' + buttons + '</div>' +
      content +
      (entries.length && context.scheduleError ? '<p class="komi-home-subtitle" role="status">Не удалось обновить расписание. Показаны последние подтверждённые даты. Попробуйте ещё раз.</p>' : '') +
      '</section>';
  }
  // Update only the calendar and restore focus to the day or refresh control.
  function updateUpcoming(container, context = {}) {
    if (!container) return null;
    const document = container.ownerDocument;
    const previous = container.querySelector('#komiHomeUpcoming');
    const footer = container.querySelector('.stream-benefits, .komi-home-browse-footer');
    const focused = previous?.contains(document.activeElement) ? document.activeElement : null;
    const dayFocused = focused?.hasAttribute('data-home-schedule-day');
    const template = document.createElement('template');
    template.innerHTML = renderUpcoming({...context, selectedDay:context.selectedDay ?? previous?.dataset.selectedDay});
    const next = template.content.firstElementChild;
    if (!next) {
      previous?.remove();
      if (focused) container.querySelector('.komi-home-catalog-link')?.focus({preventScroll:true});
      return null;
    }
    if (previous) previous.replaceWith(next);
    else container.insertBefore(next, footer || null);
    if (focused) (next.querySelector(dayFocused
      ? '.komi-home-calendar-days [aria-pressed="true"]' : '.komi-home-schedule-refresh') ||
      next.querySelector('.komi-home-schedule-refresh') ||
      (next.hasAttribute('tabindex') ? next : null))?.focus({preventScroll:true});
    return next;
  }

  function renderScheduleShell() {
    return '<section class="komi-schedule" aria-labelledby="komiScheduleTitle"><header class="komi-schedule-header">' +
      '<div><h1 id="komiScheduleTitle">Календарь серий</h1><p>Ближайшие эфиры по местному времени' +
      '<span data-schedule-time-zone></span>. Озвучка может появиться позже.</p></div>' +
      '<div class="komi-schedule-actions"><a href="#komiScheduleRecent">Доступные серии</a>' +
      '<button type="button" data-schedule-refresh hidden>Обновить</button></div></header>' +
      '<div class="komi-schedule-columns"><section aria-labelledby="komiScheduleAirings">' +
      '<h2 id="komiScheduleAirings">Эфиры на неделю</h2><div class="komi-schedule-days" role="group" aria-label="День эфира"></div>' +
      '<p class="komi-schedule-status komi-schedule-day-status" data-schedule-status role="status">Загружаем расписание…</p><div data-schedule-nearest hidden></div><div data-schedule-airings hidden></div>' +
      '<noscript><p>Включите JavaScript, чтобы увидеть расписание в вашем часовом поясе.</p><a href="/catalog">Открыть каталог</a></noscript></section>' +
      '<section aria-labelledby="komiScheduleRecent"><h2 id="komiScheduleRecent">Уже можно смотреть</h2><div data-schedule-recent></div></section></div></section>';
  }
  function localDayKey(date) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
  }
  function scheduleDays(now) {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return Array.from({length:7}, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return date;
    });
  }
  const mountedSchedules = new WeakMap();
  function mountSchedule(container, context) {
    if (!container) return;
    let shell = container.querySelector('.komi-schedule');
    if (!shell) {
      container.innerHTML = renderScheduleShell();
      shell = container.firstElementChild;
    }
    let state = mountedSchedules.get(shell);
    if (!state) {
      const days = shell.querySelector('.komi-schedule-days');
      const refresh = shell.querySelector('[data-schedule-refresh]');
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const zoneLabel = shell.querySelector('[data-schedule-time-zone]');
      if (timeZone && zoneLabel) zoneLabel.textContent = ' (' + timeZone + ')';
      state = {days, refresh, selected:null, week:'', status:shell.querySelector('[data-schedule-status]'),
        airings:shell.querySelector('[data-schedule-airings]'), recent:shell.querySelector('[data-schedule-recent]'),
        nearest:shell.querySelector('[data-schedule-nearest]')};
      days.addEventListener('click', event => {
        const day = event.target.closest('button[data-day]');
        if (!day || state.selected === day.dataset.day) return;
        state.selected = day.dataset.day;
        updateSchedule(state);
      });
      refresh.hidden = false;
      refresh.addEventListener('click', () => {
        if (refresh.getAttribute('aria-disabled') !== 'true') state.context.refresh();
      });
      mountedSchedules.set(shell, state);
    }
    state.context = context;
    updateSchedule(state);
  }
  function updateSchedule(state) {
    const context = state.context;
    const dates = scheduleDays(currentTime(context));
    const keys = dates.map(localDayKey);
    if (state.selected && !keys.includes(state.selected)) state.selected = null;
    if (state.week !== keys[0]) {
      state.week = keys[0];
      const label = new Intl.DateTimeFormat('ru-RU', {weekday:'short'});
      const full = new Intl.DateTimeFormat('ru-RU', {weekday:'long', day:'numeric', month:'long'});
      state.days.innerHTML = '<button type="button" data-day="">Все дни</button>' + dates.map((date, index) =>
        '<button type="button" data-day="' + keys[index] + '" aria-label="' + escape(full.format(date)) + '">' +
        '<span>' + escape(index === 0 ? 'Сегодня' : label.format(date)) + '</span><strong>' + date.getDate() + '</strong></button>').join('');
    }
    const busy = context.scheduleLoading || (!context.scheduleReady && !context.scheduleFailed) ||
      (!context.catalogReady && !context.catalogFailed);
    state.refresh.setAttribute('aria-disabled', String(busy));
    const upcoming = upcomingEntries(context.animeList, context);
    const dayOf = entry => localDayKey(new Date(entry.date));
    const availableDays = new Set(upcoming.map(dayOf));
    if (!busy && state.selected && !availableDays.has(state.selected)) {
      const selectedIndex = keys.indexOf(state.selected);
      const closest = keys.map((key, index) => ({key, index}))
        .filter(({key}) => availableDays.has(key))
        .sort((a, b) => Math.abs(a.index - selectedIndex) - Math.abs(b.index - selectedIndex) || b.index - a.index)[0];
      if (closest) {
        const restoreFocus = state.days.contains(state.days.ownerDocument.activeElement);
        state.selected = closest.key;
        if (restoreFocus) state.days.querySelector('[data-day="' + state.selected + '"]')?.focus({preventScroll:true});
      }
    }
    const selected = state.selected ?? keys.find(key => availableDays.has(key)) ?? '';
    state.days.hidden = !busy && !keys.some(key => availableDays.has(key));
    for (const button of state.days.querySelectorAll('button'))
      button.setAttribute('aria-pressed', String(button.dataset.day === selected));
    const airings = upcoming.filter(entry => {
      const key = dayOf(entry);
      return selected ? key === selected : keys.includes(key);
    });
    const recent = selectRecent(context.animeList, context);
    const message = context.catalogFailed ? 'Каталог загружен не полностью. Нажмите «Обновить», чтобы повторить.' :
      context.scheduleFailed ? (airings.length ? 'Не удалось обновить расписание. Показаны сохранённые даты.' :
        'Расписание временно недоступно. Нажмите «Обновить», чтобы повторить.') :
      busy ? 'Загружаем расписание…' : airings.length ? '' :
      state.selected === keys[0] ? 'На сегодня нет подтверждённых эфиров.' :
      state.selected ? 'На выбранную дату нет подтверждённых эфиров.' : 'На эту неделю нет подтверждённых эфиров.';
    state.status.textContent = message;
    state.status.hidden = !message;
    const next = !busy && !airings.length && upcoming[0];
    const nearest = next ? '<p class="komi-schedule-status komi-schedule-day-status">Ближайший из известных эфиров</p>' +
      cards([next], context, true, true) : '';
    for (const [node, markup] of [[state.nearest,nearest],[state.airings, airings.length ? cards(airings, context, true, true) : ''],
      [state.recent, recent.length ? cards(recent, context, false, true) :
        '<p class="komi-schedule-status">' + (context.catalogFailed ? 'Не удалось обновить список серий.' :
          !context.catalogReady ? 'Проверяем новые серии…' : 'Недавно добавленных серий пока нет.') + '</p>']]) {
      node.hidden = !markup;
      if (node.komiScheduleMarkup === markup) continue;
      node.komiScheduleMarkup = markup;
      node.innerHTML = markup;
      root.komiObserveCatalogPosters?.(node);
    }
  }
  const api = {canonicalId, selectRecent, selectUpcoming, renderRecent, renderUpcoming, updateUpcoming, renderScheduleShell, mountSchedule, mountRecentArtwork, episodeStill};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KomiHomeReleases = api;
})(globalThis);
