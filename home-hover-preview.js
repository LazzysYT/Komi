/* Home card discovery: use the catalogue already in memory; no extra requests. */
(function (root) {
  'use strict';
  const page = root.document;
  const desktop = root.matchMedia('(hover: hover) and (pointer: fine)');
  const selector = '.komi-home-discovery .komi-editorial-card:not(.komi-poster-card)[data-komi-anime-id]';
  const panelId = 'komi-home-card-preview';
  let items = [];
  let active = null;
  let frame = null;
  let observer = null;
  let timer = 0;
  let described = null;
  let ticket = null;
  let stylesheet = null;

  function loadStyles() {
    if (stylesheet) return stylesheet;
    stylesheet = new Promise(resolve => {
      const link = page.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/home-hover-preview.css?v=20261206-home-hover';
      link.addEventListener('load', () => resolve(true), {once:true});
      link.addEventListener('error', () => {
        link.remove();
        stylesheet = null;
        resolve(false);
      }, {once:true});
      page.head.append(link);
    });
    return stylesheet;
  }

  const cardFrom = element => element?.closest?.(selector) || null;
  const text = value => typeof value === 'string' ? value.trim() : '';
  function studiosOf(anime) {
    const names = Array.isArray(anime.studios) && anime.studios.length ? anime.studios : [anime.studio];
    return [...new Set(names.slice(0, 8).map(studio =>
      text(typeof studio === 'object' ? studio?.name : studio)
    ).filter(Boolean))].join(', ');
  }

  function dismiss() {
    root.clearTimeout(timer);
    timer = 0;
    ticket = null;
    if (described) {
      const ids = (described.getAttribute('aria-describedby') || '').split(/\s+/)
        .filter(id => id && id !== panelId);
      if (ids.length) described.setAttribute('aria-describedby', ids.join(' '));
      else described.removeAttribute('aria-describedby');
      described = null;
    }
    observer?.disconnect();
    observer = null;
    frame?.remove();
    frame = null;
    active = null;
  }

  async function render(card, mode, currentTicket) {
    timer = 0;
    const link = card.querySelector('.komi-discovery-card, .komi-home-release-card');
    if (!desktop.matches || !card.isConnected || !link ||
        (mode === 'focus' && page.activeElement !== link)) {
      dismiss();
      return;
    }
    const id = card.dataset.komiAnimeId;
    const anime = items.find(item => String(item?.id) === id);
    if (!anime) { dismiss(); return; }
    const source = anime.desc || anime.description;
    const synopsis = root.KomiDescription?.hero
      ? root.KomiDescription.hero(id, source, {live:true}) : text(source);
    const studio = studiosOf(anime);
    if (!synopsis && !studio) { dismiss(); return; }
    const styled = await loadStyles();
    if (ticket !== currentTicket) return;
    if (!styled || !card.isConnected) { dismiss(); return; }

    const rect = card.getBoundingClientRect();
    const width = page.documentElement.clientWidth;
    const height = page.documentElement.clientHeight;
    if (!rect.width || !rect.height || rect.left >= width || rect.right <= 0 ||
        rect.top >= height || rect.bottom <= 0) { dismiss(); return; }
    frame = page.createElement('div');
    frame.id = panelId;
    frame.className = 'komi-home-card-preview';
    frame.setAttribute('role', 'tooltip');
    if (studio) {
      const line = page.createElement('div');
      line.className = 'komi-home-card-preview-studio';
      line.textContent = 'Студия · ' + studio;
      frame.append(line);
    }
    if (synopsis) {
      const line = page.createElement('p');
      line.textContent = synopsis;
      frame.append(line);
    }
    // Prefer the outside edge of the poster, never displace the card or steal
    // input from the one existing card status menu.
    const margin = 12;
    const minimum = Math.min(272, width - margin * 2);
    const right = Math.max(0, width - rect.right - margin * 2);
    const left = Math.max(0, rect.left - margin * 2);
    const beside = Math.max(right, left) >= minimum;
    const sideWidth = right >= left ? right : left;
    const targetWidth = Math.min(312, beside ? sideWidth : width - margin * 2);
    frame.style.width = targetWidth + 'px';
    page.body.append(frame);
    const panelHeight = frame.offsetHeight;
    const above = rect.top - panelHeight - margin;
    const below = rect.bottom + margin;
    const x = beside ? (right >= left ? rect.right + margin : rect.left - margin - targetWidth) : rect.left;
    const y = beside ? rect.top + margin : (above >= margin ? above : below);
    // If there is no side or vertical space, avoid covering the card controls.
    if (!beside && above < margin && below + panelHeight > height - margin) { dismiss(); return; }
    frame.style.left = Math.max(margin, Math.min(width - targetWidth - margin, x)) + 'px';
    frame.style.top = Math.max(margin, Math.min(height - panelHeight - margin, y)) + 'px';
    frame.classList.add('is-visible');
    described = link;
    const ids = new Set((link.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
    ids.add(panelId);
    link.setAttribute('aria-describedby', [...ids].join(' '));
    observer = new MutationObserver(() => {
      if (!card.isConnected || !card.matches(selector)) dismiss();
    });
    observer.observe(page.body, {childList:true, subtree:true});
  }

  function start(card, mode) {
    if (active === card) return;
    dismiss();
    if (!desktop.matches || !card) return;
    active = card;
    const currentTicket = ticket = {};
    timer = root.setTimeout(() => render(card, mode, currentTicket), 350);
  }

  page.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch' || !desktop.matches) return;
    const card = cardFrom(event.target);
    if (card && cardFrom(event.relatedTarget) !== card) start(card, 'pointer');
  });
  page.addEventListener('pointerout', event => {
    if (event.pointerType === 'touch' || !active) return;
    if (cardFrom(event.target) === active && cardFrom(event.relatedTarget) !== active) dismiss();
  });
  page.addEventListener('focusin', event => {
    const card = cardFrom(event.target);
    if (card && event.target.matches('.komi-discovery-card:focus-visible, .komi-home-release-card:focus-visible')) {
      start(card, 'focus');
    } else if (active) dismiss();
  });
  page.addEventListener('focusout', event => {
    if (active && cardFrom(event.target) === active && cardFrom(event.relatedTarget) !== active) dismiss();
  });
  page.addEventListener('keydown', event => {
    if (active && event.key === 'Escape') dismiss();
  }, true);
  page.addEventListener('pointerdown', () => { if (active) dismiss(); }, true);
  page.addEventListener('scroll', () => { if (active) dismiss(); }, {capture:true, passive:true});
  root.addEventListener('resize', dismiss, {passive:true});
  root.addEventListener('pagehide', dismiss);
  desktop.addEventListener?.('change', dismiss);
  root.KomiHomeHoverPreview = Object.freeze({
    setItems(value) { items = Array.isArray(value) ? value : []; }
  });
})(window);
