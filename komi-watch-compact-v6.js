/* Compact watch layout: presentation adapter around the existing player, Supabase and Watch Party handlers. */
(function (root) {
  'use strict';
  if (typeof root.KomiPlayerUX?.mount !== 'function') return;

  const previousMount = root.KomiPlayerUX.mount;
  const create = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };

  function refineWatch(context, settings = {}) {
    const content = context?.content;
    const stage = content?.querySelector('.komi-watch-stage');
    const wrapper = stage?.querySelector('.player-wrapper');
    const heading = content?.querySelector('.komi-player-heading');
    const controls = stage?.querySelector('.komi-watch-controls');
    const sidebar = stage?.querySelector('.komi-watch-sidebar');
    if (!wrapper || !heading || !controls || !sidebar) return;

    const titleActions = heading.querySelector('.komi-title-actions');
    stage.classList.add('komi-cinema-v7','komi-two-row-layout');
    const navigation = controls.querySelector('.komi-episode-navigation') || heading.querySelector('.komi-episode-navigation');
    if (navigation) {
      navigation.querySelectorAll('.komi-watch-navbtn').forEach((btn, index) => {
        const text = btn.textContent.trim();
        const arrow = root.KomiPlayerUX.playerIcon(index ? 'M5 12h14m-7-7 7 7-7 7' : 'M19 12H5m7-7-7 7 7 7');
        arrow.classList.add('komi-cinema-nav-arrow');
        btn.replaceChildren(arrow);
        if (index) btn.prepend(create('span','komi-cinema-next-text',text));
        btn.title = index ? 'Следующая серия' : 'Предыдущая серия';
      });
    }

    const actions = create('div', 'komi-watch-quick-actions komi-two-row-actions');
    const lights = content.querySelector('.komi-cinema-lights');
    const status = titleActions?.querySelector('.komi-status-picker');
    const favorite = titleActions?.querySelector(':scope > button');
    if (status) {
      status.classList.add('komi-compact-list');
      actions.append(status);
    }
    // Move the original favorite button, retaining its handler. The icon is
    // decorative CSS; the text is the accessible label.
    if (favorite) {
      favorite.classList.add('komi-compact-favorite');
      favorite.setAttribute('aria-pressed', String(/В избранном/.test(favorite.textContent)));
      favorite.textContent = favorite.textContent.replace(/^[★♥♡]\s*/u, '');
      actions.append(favorite);
    }

    const party = controls.querySelector('.komi-cinema-party');
    if (party) {
      party.textContent = 'Смотреть вместе';
      party.removeAttribute('aria-label');
      if (!party.disabled) party.title = 'Создать комнату на текущей серии';
      actions.append(party);
    }
    if (lights) actions.append(lights);

    let more = controls.querySelector('.komi-deck-more');
    if (!more) {
      more = create('details', 'komi-deck-more');
      const trigger = create('summary', '', '•••');
      trigger.setAttribute('aria-label', 'Дополнительные действия плеера');
      more.append(trigger, create('div', 'komi-deck-menu'));
    }
    const menu = more.querySelector('.komi-deck-menu');
    // Detach the nested menu before moving remaining control groups.
    // A group containing the menu cannot be appended inside that menu.
    actions.append(more);
    const source = controls.querySelector('.komi-watch-source');
    const translation = source?.querySelector('#komiWatchSourceSelect');
    if (translation) {
      const field = translation.parentElement;
      const filtered = create('select','komi-filtered-track');
      filtered.setAttribute('aria-label','Выбрать перевод для текущей серии');
      filtered.title = 'Студия перевода';
      const tabs = root.KomiPlayerUX.createTrackTabs(translation, options => {
        filtered.replaceChildren(...options.map(option => new Option(option.textContent,option.value)));
        filtered.value = translation.value;
        if (filtered.selectedIndex < 0) {
          const placeholder = new Option(options.length ? 'Выбрать перевод' : 'Для этой серии недоступно','',true,true);
          placeholder.disabled = true;
          filtered.prepend(placeholder);
        }
        filtered.disabled = !options.length;
      });
      [...tabs.querySelectorAll('button')].forEach((tab,index) => {
        const label = tab.firstChild;
        if (label?.nodeType !== 3) return;
        const name = label.textContent;
        label.replaceWith(create('span','komi-track-full',name),
          create('span','komi-track-short',index ? 'Суб.' : 'Озв.'));
      });
      filtered.addEventListener('change', () => {
        if (!filtered.value || filtered.value === translation.value) return;
        translation.value = filtered.value;
        translation.dispatchEvent(new Event('change',{bubbles:true}));
        const replacement = content.querySelector('.komi-filtered-track');
        if (replacement !== filtered) replacement?.focus({preventScroll:true});
      });
      field.classList.add('komi-track-field');
      translation.hidden = true;
      field.querySelector('label').hidden = true;
      field.append(tabs,filtered);
    }
    // First row: the same native provider and studio controls on desktop
    // and phones, plus previous/next. Keep the existing touch sheets as
    // alternatives in the More menu and the episode sidebar.
    const mobileDock = controls.querySelector('.komi-mobile-watch-actions') ||
      create('div','komi-mobile-watch-actions');
    mobileDock.classList.add('komi-player-support','komi-two-row-source');
    const episodes = mobileDock.querySelector('.komi-mobile-watch-episodes');
    if (episodes) {
      episodes.classList.add('komi-sidebar-episode-sheet');
      sidebar.querySelector('.komi-watch-side-heading')?.append(episodes);
    }
    for (const [key,caption,selector] of [
      ['player','Плеер','#komiWatchPlayerSelect'],
      ['source','Озвучка','#komiWatchSourceSelect']
    ]) {
      const trigger = mobileDock.querySelector('.komi-mobile-watch-' + key);
      const select = source?.querySelector(selector);
      const selected = select?.selectedOptions[0]?.textContent.trim();
      if (select && selected) select.title = selected;
      if (!trigger || !selected) continue;
      trigger.textContent = caption + ': ' + selected;
      trigger.setAttribute('aria-label',trigger.textContent);
      trigger.classList.remove('komi-mobile-watch-' + key);
      trigger.classList.add('komi-alternate-player-sheet');
      trigger.addEventListener('click', () => {
        // The overflow closes when its sheet opens; return focus to the
        // always-visible summary rather than a hidden item inside it.
        more.open = false;
        void root.KomiMobileSheets?.openSource(more.firstElementChild,key === 'player');
      },context.abort?.signal ? {signal:context.abort.signal} : undefined);
      menu?.append(trigger);
    }
    const help = mobileDock.querySelector('#komiPlayerHelp') || controls.querySelector('#komiPlayerHelp');
    if (help && menu) {
      menu.append(help);
      help.addEventListener('click', () => {
        more.open = false;
        // When the recovery panel closes, the focused menu item is no
        // longer visible. Opening recovery already focuses its retry button.
        if (content.querySelector('#komiPlayerRecovery')?.hidden)
          more.firstElementChild?.focus({preventScroll:true});
      },context.abort?.signal ? {signal:context.abort.signal} : undefined);
    }
    if (source) mobileDock.append(source);
    if (navigation) mobileDock.append(navigation);
    mobileDock.setAttribute('role','group');
    mobileDock.setAttribute('aria-label','Плеер, перевод и серии');
    stage.append(mobileDock);
    actions.setAttribute('role','group');
    actions.setAttribute('aria-label','Действия просмотра');
    const playbackNotes = content.querySelector('.komi-watch-playback-notes');
    const markWatched = content.querySelector('.komi-cinema-mark-watched');
    if (playbackNotes && markWatched && !context.video) playbackNotes.append(markWatched);
    const gate = wrapper.querySelector('.komi-cinema-source-gate');
    if (gate) {
      const fallback = content.querySelector('.crunchy-hero-poster')?.src;
      const art = settings.watchStill || settings.watchBanner || fallback;
      let backdrop;
      try {
        backdrop = art ? new URL(art,location.href) : null;
        if (backdrop && (!['https:','http:'].includes(backdrop.protocol) || backdrop.username || backdrop.password ||
            (backdrop.protocol==='http:' && backdrop.origin!==location.origin))) backdrop=null;
      } catch {}
      if (backdrop) {
        const image = create('img','komi-source-gate-backdrop');
        image.alt = ''; image.setAttribute('aria-hidden','true'); image.referrerPolicy='no-referrer';
        image.decoding='async';
        image.addEventListener('error',()=>image.remove(),{once:true});
        image.src=backdrop.href;
        gate.prepend(image);
      }
    }
    const adfree = controls.querySelector('.komi-adfree-option');
    if (adfree && menu) menu.append(adfree);
    const recovery = content.querySelector('#komiPlayerRecovery');
    if (recovery) {
      // Keep source recovery accessible when the overflow menu is closed.
      recovery.classList.remove('komi-recovery-in-menu');
      wrapper.append(recovery);
    }
    const views = sidebar.querySelector('.komi-episode-view-toggle');
    if (views) sidebar.querySelector('.komi-episode-number-grid')?.before(views);
    const drawer = controls.querySelector('.komi-episodes-toggle');
    if (drawer && lights) {
      // A single cinema mode owns dimming and wide-screen episode placement.
      // Reuse the sidebar's original action so opening and closing the mode
      // does not reset the active episode, watch history, or focus.
      const narrow = root.matchMedia?.('(max-width:767px)');
      const syncCinemaLayout = () => {
        const below = lights.getAttribute('aria-pressed') === 'true' && !narrow?.matches;
        if (context.modal.classList.contains('komi-episodes-collapsed') !== below) drawer.click();
      };
      const options = context.abort?.signal ? {signal:context.abort.signal} : undefined;
      lights.addEventListener('click',syncCinemaLayout,options);
      narrow?.addEventListener?.('change',syncCinemaLayout,options);
      syncCinemaLayout();
    }
    drawer?.remove();
    const share = controls.querySelector('.komi-cinema-share');
    if (share) {
      const arrow = document.createElementNS('http://www.w3.org/2000/svg','svg');
      arrow.setAttribute('viewBox','0 0 24 24');
      arrow.setAttribute('width','17'); arrow.setAttribute('height','17');
      arrow.setAttribute('aria-hidden','true'); arrow.setAttribute('focusable','false');
      const glyph = document.createElementNS('http://www.w3.org/2000/svg','path');
      glyph.setAttribute('d','M6 18 18 6M9 6h9v9'); glyph.setAttribute('stroke','currentColor');
      glyph.setAttribute('stroke-width','2'); glyph.setAttribute('stroke-linejoin','round');
      glyph.setAttribute('stroke-linecap','round'); glyph.setAttribute('fill','none');
      arrow.append(glyph); share.replaceChildren(arrow);
      share.title = 'Поделиться серией'; actions.append(share);
    }

    // Move only remaining original actions; keep their own registered listeners.
    if (menu) {
      const leftovers = [...controls.children];
      leftovers.forEach(el => {
        if (el === more || el === source || el === navigation || el === adfree || el.contains(menu) || el.classList.contains('komi-cinema-action-status')) return;
        // Move each complete control group: labels, hidden state and nested menus stay intact.
        if (el.matches('button,a,details,select,label') || el.querySelector('button,a,details,select')) menu.append(el);
      });
    }
    more.querySelector('summary')?.setAttribute('title', 'Дополнительно');
    if (more.parentElement !== actions) actions.append(more);
    // More stays visually and semantically after cinema and share.
    actions.append(more);
    const feedback = controls.querySelector('.komi-cinema-action-status');
    if (feedback) {
      feedback.classList.add('komi-two-row-feedback');
      actions.append(feedback);
    }

    stage.prepend(heading);
    stage.append(actions);
    controls.classList.add('komi-deck-parked');
    if (titleActions && !titleActions.children.length) titleActions.remove();

    const sideHead = sidebar.querySelector('.komi-watch-side-heading');
    const search = sidebar.querySelector('.komi-episode-search');
    if (sideHead && search) {
      const filters = create('div','komi-episode-filters');
      sideHead.after(filters);
      filters.append(search);
      if (views) filters.append(views);
    }

    const grid = sidebar.querySelector('.komi-episode-number-grid');
    const firstExtra = grid?.querySelector('.komi-episode-number[data-supplemental-label]:not([data-supplemental-label=""])');
    if (firstExtra) {
      const divider = create('div','komi-cinema-extra-divider','Дополнительные выпуски');
      divider.setAttribute('role','heading');
      divider.setAttribute('aria-level','4');
      firstExtra.before(divider);
    }

    const extrasSummary = content.querySelector('.komi-clean-extras > summary');
    if (extrasSummary) extrasSummary.textContent = 'Подробнее об аниме';

    // The follow control is mounted asynchronously by app-main.js; moving the
    // existing button preserves its Supabase subscriptions and click handler.
    function attachBell() {
      if (!sideHead?.isConnected) return;
      const host = content.querySelector('.komi-episode-follow-control');
      if (!host) return;
      if (host.parentElement !== sideHead) sideHead.append(host);
      host.removeAttribute('style');
      host.querySelector('button')?.setAttribute('aria-label', host.querySelector('button')?.textContent || 'Уведомления о новых сериях');
    }
    attachBell();
    const bellObserver = new MutationObserver(attachBell);
    bellObserver.observe(content, {childList:true,subtree:true,characterData:true});
    context.abort?.signal.addEventListener('abort', () => bellObserver.disconnect(), {once:true});

    const closeMenus = event => {
      for (const details of content.querySelectorAll('.komi-deck-more[open], .komi-status-picker[open]')) {
        if (event.type === 'keydown' || !details.contains(event.target)) details.open = false;
      }
    };
    document.addEventListener('pointerdown', closeMenus, context.abort?.signal ? {signal:context.abort.signal} : undefined);
    content.addEventListener('keydown', event => {
      if (event.key === 'Escape') closeMenus(event);
    }, context.abort?.signal ? {signal:context.abort.signal} : undefined);
  }

  root.KomiPlayerUX.mount = function mountCompactWatch(settings = {}) {
    const context = previousMount(settings);
    if (context) refineWatch(context, settings);
    return context;
  };

  if (root.KomiComments && typeof root.KomiComments.mount === 'function') {
    const previousCommentsMount = root.KomiComments.mount;
    root.KomiComments.mount = function mountInlineComments(animeId, episodeContext) {
      const result = previousCommentsMount(animeId, episodeContext);
      const content = document.getElementById('watchModalContent');
      const stage = content?.querySelector('.komi-watch-stage');
      const section = content?.querySelector('#komiAnimeComments');
      if (!stage || !section) return result;
      stage.append(section);
      return result;
    };
  }

  // A detail action opens the existing anime details accordion; the card itself
  // still opens the episode normally, including on touch screens.
  document.addEventListener('click', event => {
    const detail = event.target.closest?.('[data-komi-card-detail]');
    if (!detail) return;
    event.preventDefault();
    event.stopPropagation();
    const id = detail.closest('.anime-card')?.dataset.komiAnimeId;
    if (!/^[1-9][0-9]{0,14}$/.test(String(id || '')) || typeof root.openWatchModal !== 'function') return;
    Promise.resolve(root.openWatchModal(id)).then(() => {
      const pane = document.querySelector('#watchModal .komi-clean-extras');
      if (!pane) return;
      pane.open = true;
      pane.scrollIntoView({block:'start',behavior:root.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
    }).catch(error => console.warn('Komi details:',error));
  }, true);
})(globalThis);
