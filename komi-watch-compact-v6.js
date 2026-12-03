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

    const logo = content.querySelector('.komi-watch-rail-logo');
    if (logo) {
      logo.textContent = 'K';
      logo.title = 'KomiAnime — на главную';
    }

    const titleActions = heading.querySelector('.komi-title-actions');
    const rating = titleActions?.querySelector('.komi-title-rating');
    const summaryLine = heading.querySelector('p');
    if (rating && summaryLine) {
      rating.textContent = ' · Рейтинг ' + rating.textContent.trim();
      summaryLine.append(rating);
    }

    stage.classList.add('komi-cinema-v7');
    const label = create('span','komi-cinema-kicker','Кинозал Komi');
    heading.firstElementChild?.prepend(label);
    const navigation = controls.querySelector('.komi-episode-navigation') || heading.querySelector('.komi-episode-navigation');
    if (navigation) {
      navigation.querySelectorAll('.komi-watch-navbtn').forEach((btn, index) => {
        btn.replaceChildren(create('span','komi-cinema-nav-glyph',index ? '›' : '‹'));
        btn.firstChild.setAttribute('aria-hidden','true');
        if (index) btn.prepend(create('span','komi-cinema-next-text','Следующая'));
        btn.title = index ? 'Следующая серия' : 'Предыдущая серия';
      });
    }

    const actions = create('div', 'komi-watch-quick-actions');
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
      party.title = 'Создать комнату на текущей серии';
      party.remove();
    }

    let more = controls.querySelector('.komi-deck-more');
    if (!more) {
      more = create('details', 'komi-deck-more');
      const trigger = create('summary', '', '•••');
      trigger.setAttribute('aria-label', 'Дополнительные действия');
      more.append(trigger, create('div', 'komi-deck-menu'));
    }
    const menu = more.querySelector('.komi-deck-menu');
    // Detach the nested menu before moving remaining control groups.
    // A group containing the menu cannot be appended inside that menu.
    actions.append(more);
    const source = controls.querySelector('.komi-watch-source');
    // One persistent bar: desktop uses the original select, while phones
    // keep the existing sheets. Neither relies on a hover-only iframe HUD.
    let mobileDock = controls.querySelector('.komi-mobile-watch-actions');
    if (!mobileDock && root.KomiMobileSheets) {
      mobileDock = create('div','komi-mobile-watch-actions');
      const episodes = create('button','komi-mobile-watch-episodes','Серии');
      mobileDock.append(episodes);
      if (source?.querySelector('#komiWatchPlayerSelect')) mobileDock.append(create('button','komi-mobile-watch-player','Плеер'));
      if (source) mobileDock.append(create('button','komi-mobile-watch-source','Перевод'));
      for (const btn of mobileDock.children) { btn.type='button'; btn.setAttribute('aria-haspopup','dialog'); btn.setAttribute('aria-controls','komiMobileSheet'); }
    }
    if (mobileDock) {
      mobileDock.classList.add('komi-player-support');
      if (source) mobileDock.prepend(source);
      for (const [key,caption,selector] of [
        ['player','Плеер','#komiWatchPlayerSelect'],
        ['source','Перевод','#komiWatchSourceSelect']
      ]) {
        const trigger = mobileDock.querySelector('.komi-mobile-watch-' + key);
        const selected = source?.querySelector(selector)?.selectedOptions[0]?.textContent.trim();
        if (!trigger || !selected) continue;
        trigger.replaceChildren(create('span','komi-cinema-dock-caption',caption),
          create('strong','komi-cinema-dock-value',selected));
        trigger.setAttribute('aria-label',caption+': '+selected);
      }
      const help = mobileDock.querySelector('#komiPlayerHelp');
      if (help) {
        help.setAttribute('aria-label','Видео не работает?');
        help.title='Видео не работает?';
        help.replaceChildren(create('span','komi-cinema-help-icon','?'));
        help.firstChild.setAttribute('aria-hidden','true');
      }
      const wide = root.matchMedia?.('(min-width:1051px)');
      const placeControls = () => {
        if (!stage.isConnected) return;
        const focused = document.activeElement;
        const move = (control,target) => {
          if (!control || control.parentElement === target) return;
          if (target === actions && party?.parentElement === actions) party.before(control);
          else target.append(control);
          if (control.contains(focused)) focused?.focus({preventScroll:true});
        };
        move(navigation, wide?.matches ? heading : mobileDock);
        move(help, wide?.matches && context.video ? actions : mobileDock);
      };
      placeControls();
      wide?.addEventListener?.('change',placeControls,context.abort?.signal ? {signal:context.abort.signal} : undefined);
      const playerRow = wrapper.parentElement === stage ? wrapper : wrapper.closest('.komi-watch-main');
      if (playerRow?.parentElement === stage) playerRow.after(mobileDock);
      else stage.append(mobileDock);
    } else { if (source && menu) menu.append(source); if (navigation) heading.append(navigation); }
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
      if (recovery.parentElement !== stage) stage.append(recovery);
    }
    const views = sidebar.querySelector('.komi-episode-view-toggle');
    if (views) sidebar.querySelector('.komi-episode-number-grid')?.before(views);
    const drawer = controls.querySelector('.komi-episodes-toggle');
    if (drawer) actions.append(drawer);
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
    if (party || share) {
      const phone = root.matchMedia?.('(max-width:767px)');
      const placeSecondaryActions = () => {
        const target = phone?.matches && menu ? menu : actions;
        if (share) {
          if (target === actions) more.before(share);
          else target.append(share);
        }
        if (party) target.append(party);
      };
      placeSecondaryActions();
      phone?.addEventListener?.('change', placeSecondaryActions, context.abort?.signal ? {signal:context.abort.signal} : undefined);
    }
    const feedback = controls.querySelector('.komi-cinema-action-status');
    if (feedback) actions.append(feedback);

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

    // Mirror the verified, account-scoped sidebar avatar as it loads or changes.
    const account = content.querySelector('.komi-watch-rail-avatar');
    const sourceAvatar = document.getElementById('sidebarAvatarIcon');
    function syncAvatar() {
      if (!account?.isConnected || !sourceAvatar) return;
      const sourceImage = sourceAvatar.querySelector('img');
      const destination = account.querySelector('img');
      if (!sourceImage?.src) {
        destination?.remove();
        account.classList.remove('komi-has-avatar');
        return;
      }
      if (destination?.src === sourceImage.src) return;
      const image = sourceImage.cloneNode(false);
      image.removeAttribute('id');
      image.alt = '';
      image.loading = 'eager';
      image.addEventListener('error', () => {
        image.remove();
        account.classList.remove('komi-has-avatar');
      }, {once:true});
      account.replaceChildren(image);
      account.classList.add('komi-has-avatar');
    }
    syncAvatar();
    if (sourceAvatar && account) {
      const avatarObserver = new MutationObserver(syncAvatar);
      avatarObserver.observe(sourceAvatar, {childList:true,subtree:true,attributes:true,attributeFilter:['src']});
      const closeObserver = new MutationObserver(() => {
        if (!context.modal.classList.contains('active')) {
          avatarObserver.disconnect();
          closeObserver.disconnect();
        }
      });
      closeObserver.observe(context.modal,{attributes:true,attributeFilter:['class']});
      context.abort?.signal.addEventListener('abort', () => {
        avatarObserver.disconnect();closeObserver.disconnect();
      }, {once:true});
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
      const field = section.querySelector('.komi-comments-input');
      if (field) {
        field.rows = 2;
      }
      const form = section.querySelector('.komi-comments-form');
      if (form && !form.querySelector('.komi-comment-compose-avatar')) {
        const avatar = create('span', 'komi-comment-compose-avatar', 'K');
        avatar.setAttribute('aria-hidden','true');
        const existing = document.querySelector('#sidebarAvatarIcon img');
        if (existing?.src) {
          const img = existing.cloneNode(false);
          img.alt = '';
          avatar.replaceChildren(img);
        }
        form.prepend(avatar);
        // The author is determined by Supabase; the explanatory debug text
        // is redundant for a signed-in user, but login help stays visible.
        const hint = form.querySelector('.komi-comments-actions small');
        if (hint?.textContent?.includes('Имя берётся из твоего профиля')) hint.remove();
      }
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
