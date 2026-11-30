/* Komi Cinema HUD V4.
 * Site-owned controls surround the media surface; no access to cross-origin iframe DOM.
 * Episodes and sources use the existing verified catalog and player lifecycle.
 */
(function (root) {
  'use strict';
  if (!root.KomiPlayerUX || typeof root.KomiPlayerUX.mount !== 'function') return;
  const previousMount = root.KomiPlayerUX.mount;
  let active = null;
  let activeAbort = null;
  let idleTimer = null;

  function button(text, className, label) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = className;
    el.textContent = text;
    if (label) el.setAttribute('aria-label', label);
    return el;
  }

  function stillCurrent(ctx) {
    return active === ctx && ctx.content.isConnected &&
      ctx.modal.classList.contains('active') &&
      ctx.wrapper.isConnected;
  }

  function cleanup() {
    activeAbort?.abort();
    activeAbort = null;
    clearTimeout(idleTimer);
    idleTimer = null;
    if (active?.wrapper) active.wrapper.classList.remove('komi-v4-idle');
    active = null;
  }

  function enhance(ctx, settings) {
    const wrapper = ctx.content.querySelector('.player-wrapper');
    const sourceSelect = ctx.content.querySelector('#komiWatchSourceSelect');
    const heading = ctx.content.querySelector('.komi-player-heading');
    if (!wrapper || !sourceSelect || !heading || !wrapper.querySelector('video, iframe')) return;
    ctx.wrapper = wrapper;
    active = ctx;
    activeAbort = new AbortController();
    const signal = activeAbort.signal;
    const external = !!wrapper.querySelector('iframe');
    const video = wrapper.querySelector('video');
    wrapper.classList.add('komi-v4-surface');
    wrapper.classList.toggle('komi-v4-external', external);

    const shade = document.createElement('div');
    shade.className = 'komi-v4-shade';
    shade.setAttribute('aria-hidden', 'true');
    const hud = document.createElement('div');
    hud.className = 'komi-v4-hud';
    hud.setAttribute('aria-label', 'Интерфейс KomiAnime');

    const top = document.createElement('div');
    top.className = 'komi-v4-top';
    const picker = document.createElement('div');
    picker.className = 'komi-v4-picker';
    const playerSelect = ctx.content.querySelector('#komiWatchPlayerSelect');
    for (const [original, label] of [[playerSelect,'Плеер'],[sourceSelect,'Озвучка']]) {
      if (!original) continue;
      const control = document.createElement('label');
      control.className = 'komi-v4-picker-field';
      const caption = document.createElement('span');
      caption.textContent = label;
      const select = document.createElement('select');
      select.className = 'komi-v4-pill komi-v4-source-trigger';
      select.append(...Array.from(original.options, option => option.cloneNode(true)));
      select.value = original.value;
      select.disabled = original.disabled;
      if (original === playerSelect) {
        const observer = new MutationObserver(() => {
          const existing = new Set(Array.from(select.options, option => option.value));
          for (const option of original.options) {
            if (!existing.has(option.value)) select.append(option.cloneNode(true));
          }
          select.disabled = original.disabled;
        });
        observer.observe(original,{childList:true,attributes:true,attributeFilter:['disabled']});
        signal.addEventListener('abort', () => observer.disconnect(), {once:true});
      }
      select.addEventListener('change', () => {
        if (!stillCurrent(ctx) || select.value === original.value) return;
        original.value = select.value;
        original.dispatchEvent(new Event('change', {bubbles:true}));
      }, {signal});
      control.append(caption, select);
      picker.append(control);
    }

    const topActions = document.createElement('div');
    topActions.className = 'komi-v4-top-actions';
    const drawerButton = button('☷ Серии', 'komi-v4-pill komi-v4-drawer', 'Показать или скрыть список серий');
    drawerButton.addEventListener('click', async () => {
      if (!stillCurrent(ctx)) return;
      const leavingFullscreen = document.fullscreenElement === wrapper;
      if (leavingFullscreen) {
        try { await document.exitFullscreen(); } catch {}
      }
      const toggle = ctx.content.querySelector('.komi-episodes-toggle');
      if (!toggle) return;
      const collapsed = ctx.modal.classList.contains('komi-episodes-collapsed');
      if (!leavingFullscreen || collapsed) toggle.click();
      if (!ctx.modal.classList.contains('komi-episodes-collapsed')) {
        ctx.sidebar?.querySelector('.komi-episode-number.active')?.scrollIntoView?.({
          block: 'nearest', behavior: 'smooth'
        });
      }
    }, { signal });
    const fullscreen = button('⛶', 'komi-v4-pill komi-v4-fullscreen', 'Видео на весь экран');
    fullscreen.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 4H5a1 1 0 0 0-1 1v4m11-5h4a1 1 0 0 1 1 1v4M4 15v4a1 1 0 0 0 1 1h4m11-5v4a1 1 0 0 1-1 1h-4"/></svg>';
    const canUseWrapperFullscreen = typeof wrapper.requestFullscreen === 'function' &&
      document.fullscreenEnabled !== false;
    const canUseVideoFullscreen = typeof video?.webkitEnterFullscreen === 'function';
    fullscreen.disabled = !canUseWrapperFullscreen && !canUseVideoFullscreen;
    fullscreen.addEventListener('click', async () => {
      if (!stillCurrent(ctx)) return;
      try {
        if (document.fullscreenElement === wrapper) await document.exitFullscreen();
        else if (canUseWrapperFullscreen) await wrapper.requestFullscreen();
        else if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen();
        else video.webkitEnterFullscreen();
      } catch {
        ctx.note && (ctx.note.textContent = 'Полноэкранный режим недоступен в этом браузере.');
      }
    }, { signal });
    topActions.append(drawerButton, fullscreen);
    top.append(picker, topActions);

    const epActions = document.createElement('div');
    epActions.className = 'komi-v4-episode-actions';
    const previous = button('‹', 'komi-v4-circle', 'Предыдущая серия');
    previous.disabled = ctx.index <= 0;
    previous.addEventListener('click', () => {
      if (stillCurrent(ctx) && ctx.index > 0 && typeof root.openWatchModal === 'function')
        root.openWatchModal(ctx.animeId, ctx.season, ctx.index - 1);
    }, { signal });
    const next = button('›', 'komi-v4-circle komi-v4-next', 'Следующая серия');
    next.disabled = !ctx.hasNext;
    next.addEventListener('click', () => {
      if (stillCurrent(ctx) && ctx.hasNext && typeof root.openWatchModal === 'function')
        root.openWatchModal(ctx.animeId, ctx.season, ctx.index + 1);
    }, { signal });
    epActions.append(previous, next);
    topActions.prepend(epActions);
    hud.append(top);
    wrapper.append(shade, hud);
    wrapper.querySelector('.komi-playback-row')?.append(fullscreen);

    // A cross-origin iframe cannot forward mouse movement to the host.
    // Never auto-hide its controls, otherwise users could not recover them.
    function wakeHud() {
      wrapper.classList.remove('komi-v4-idle');
      clearTimeout(idleTimer);
      if (video && !video.paused && !video.komiMediaFailed) {
        idleTimer = setTimeout(() => {
          if (stillCurrent(ctx) && !video.paused && !video.komiMediaFailed &&
              !wrapper.querySelector(':focus-visible, select:focus, details[open]'))
            wrapper.classList.add('komi-v4-idle');
        }, 3200);
      }
    }
    wrapper.addEventListener('pointermove', wakeHud, { passive: true, signal });
    wrapper.addEventListener('pointerdown', wakeHud, { passive: true, signal });
    wrapper.addEventListener('focusin', wakeHud, { signal });
    video?.addEventListener('playing', wakeHud, { signal });
    video?.addEventListener('pause', wakeHud, { signal });
    video?.addEventListener('error', wakeHud, { signal });
    document.addEventListener('fullscreenchange', () => {
      fullscreen.setAttribute('aria-label', document.fullscreenElement === wrapper ?
        'Выйти из полноэкранного режима' : 'Видео на весь экран');
      wakeHud();
    }, { signal });
    wakeHud();
    if (typeof MutationObserver === 'function') {
      const observer = new MutationObserver(() => {
        if (active === ctx && !ctx.modal.classList.contains('active')) cleanup();
      });
      observer.observe(ctx.modal, { attributes: true, attributeFilter: ['class'] });
      signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    }
  }

  root.KomiPlayerUX.mount = function mountCinemaHud(settings = {}) {
    cleanup();
    const context = previousMount(settings);
    if (context) enhance(context, settings);
    return context;
  };
})(globalThis);
