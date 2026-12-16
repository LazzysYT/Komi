/* Sync the app's navigation controls with the current view. */
(() => {
  'use strict';
  const header = document.getElementById('komiMasthead');
  if (!header) return;
  const party = document.getElementById('watchPartyModal');
  const routes = [...header.querySelectorAll(':is(.komi-journey-nav,.komi-bottom-nav,.komi-layout-navigation-links) > :is(a,button)')];
  if (/Mac|iPhone|iPad/.test(navigator.platform || '')) document.documentElement.classList.add('komi-mac-shortcut');
  // Keep native links (including modifier clicks) and let the router own selection.
  const bars = [...header.querySelectorAll('.komi-journey-nav,.komi-bottom-nav')];
  // iOS pans the visual viewport without resizing the layout viewport.
  const viewport = window.visualViewport;
  if (viewport) {
    const updateDock = () => {
      const editing = document.activeElement?.matches('textarea,input:not([type=checkbox],[type=radio]),[contenteditable=true]');
      const covered = editing && viewport.scale === 1 && innerHeight - viewport.height > 120;
      header.toggleAttribute('data-keyboard', Boolean(covered));
    };
    viewport.addEventListener('resize', updateDock);
    document.addEventListener('focusin', updateDock);
    document.addEventListener('focusout', () => requestAnimationFrame(updateDock));
  }
  function alignIndicator(bar) {
    const active = bar.querySelector(':scope > :is([aria-current="page"],[aria-pressed="true"])');
    if (!active || !active.offsetWidth) {
      bar.removeAttribute('data-fluid');
      return;
    }
    const {offsetLeft:x, offsetTop:y, offsetWidth:width, offsetHeight:height} = active;
    for (const [key,value] of Object.entries({x,y,width,height})) {
      bar.style.setProperty('--fluid-' + key, value + 'px');
    }
    bar.setAttribute('data-fluid','');
  }
  const resize = new ResizeObserver(entries => {
    for (const bar of new Set(entries.map(({target}) => target.closest('nav')))) alignIndicator(bar);
  });
  for (const bar of bars) {
    resize.observe(bar);
    for (const item of bar.children) resize.observe(item);
    bar.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const items = [...bar.querySelectorAll(':scope > :is(a,button):not([disabled])')].filter(item => item.offsetWidth);
      const i = items.indexOf(event.target.closest('a,button'));
      if (i < 0) return;
      const next = {ArrowRight:i+1,ArrowDown:i+1,ArrowLeft:i-1,ArrowUp:i-1,Home:0,End:items.length-1};
      if (Object.hasOwn(next,event.key)) {
        event.preventDefault();
        items[(next[event.key]+items.length)%items.length].focus({preventScroll:true});
      } else if (event.key === ' ' && items[i].matches('a')) {
        event.preventDefault();
        if (!event.repeat) items[i].click();
      }
    });
  }
  // Filter rows can be replaced by the route renderer. Animate only the
  // new marker, keeping labels and focus targets in their final positions.
  const groups = ['.komi-home-filter-scroll .komi-home-filter-row', '.komi-catalog-quick-chips',
    '.kc-tabs', '.komi-comments-thread-switch', '.komi-friends-tabs'];
  document.addEventListener('click', event => {
    const button = event.target.closest?.('button[aria-pressed]');
    if (!button || button.disabled || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const selector = groups.find(group => button.parentElement?.matches(group));
    if (!selector) return;
    const previous = button.parentElement.querySelector(':scope > [aria-pressed="true"]');
    if (!previous || previous === button) return;
    const from = previous.getBoundingClientRect();
    requestAnimationFrame(() => {
      const next = document.querySelector(selector + ' > button[aria-pressed="true"]');
      if (!next || !next.offsetWidth || !next.animate) return;
      const to = next.getBoundingClientRect();
      if (Math.abs(to.top - from.top) > 12 || Math.abs(to.left - from.left) < 1) return;
      const fill = getComputedStyle(next).backgroundColor;
      if (!window.KeyframeEffect || !('pseudoElement' in KeyframeEffect.prototype)) return;
      next.style.setProperty('--selection-fill',fill);
      next.classList.add('komi-moving-selection');
      const motion = next.animate([
        {transform:'translateX(' + (from.left-to.left) + 'px) scaleX(' + from.width/to.width + ')'},
        {transform:'none'}
      ], {duration: parseFloat(getComputedStyle(next).getPropertyValue('--komi-slide')) || 200,
        easing:'cubic-bezier(.22,.75,.24,1)', pseudoElement:'::before'});
      const clear = () => {
        next.classList.remove('komi-moving-selection');
        next.style.removeProperty('--selection-fill');
      };
      motion.onfinish = motion.oncancel = clear;
    });
  }, true);

  const flower = document.getElementById('komiFlower');
  function initFlower(nav) {
    const trigger = nav.querySelector('button');
    const actions = nav.querySelector('[role="menu"]');
    const items = [...actions.children];
    function toggle(open, restore = false) {
      trigger.setAttribute('aria-expanded', String(open));
      trigger.setAttribute('aria-label', open
        ? (document.documentElement.lang.startsWith('uk') ? 'Закрити меню' : 'Закрыть меню')
        : nav.getAttribute('aria-label'));
      actions.inert = !open;
      if (open) items[0].focus({preventScroll:true});
      else if (restore) trigger.focus({preventScroll:true});
    }
    trigger.addEventListener('click', () => toggle(actions.inert));
    actions.addEventListener('click', event => {
      const item = event.target.closest('[role="menuitem"]');
      if (!item) return toggle(false,true);
      toggle(false,true);
      if (item.dataset.flowerRoute && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && typeof navigate === 'function') {
        event.preventDefault();
        navigate(item.dataset.flowerRoute);
      }
    });
    nav.addEventListener('keydown', event => {
      if (actions.inert) return;
      const i = items.indexOf(event.target);
      const keys = {ArrowRight:i+1,ArrowDown:i+1,ArrowLeft:i-1,ArrowUp:i-1,Home:0,End:items.length-1};
      if (event.key === 'Escape') toggle(false,true);
      else if (event.key === ' ' && items[i]?.matches('a')) items[i].click();
      else if (Object.hasOwn(keys,event.key)) items[(keys[event.key]+items.length)%items.length].focus({preventScroll:true});
      else return;
      event.preventDefault();
      event.stopPropagation();
    });
    const outside = event => {
      if (!actions.inert && !nav.contains(event.target)) toggle(false);
    };
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside);
    nav.addEventListener('focusout',event=>{
      if (event.relatedTarget && !nav.contains(event.relatedTarget)) toggle(false);
    });
    return visible => {
      nav.hidden = !visible;
      if (!visible && !actions.inert) toggle(false);
    };
  }
  const showFlower = flower && initFlower(flower);
  // ResizeObserver handles initial layout. Coalesce later route changes
  // without measuring the same selection again during feed hydration.
  let indicatorFrame = 0;
  let lastSelection;
  function syncSelectedTabs() {
    const pathView = location.pathname === '/catalog' ? 'catalog' : location.pathname === '/profile' ? 'profile'
      : location.pathname === '/shop' ? 'shop' : location.pathname === '/' && location.hash === '#mine' ? 'mine'
      : location.pathname === '/' ? 'home' : '';
    const view = typeof currentView === 'string' ? currentView : pathView;
    const partyOpen = party?.classList.contains('active') || false;
    const selection = partyOpen ? 'watch-party' : view;
    if (selection === lastSelection) return;
    const initialSelection = lastSelection === undefined;
    lastSelection = selection;
    routes.forEach(control => {
      const isParty = control.dataset.komiClick === 'watch-party';
      if (isParty) {
        control.setAttribute('aria-pressed', String(partyOpen));
      } else if (!partyOpen && (control.dataset.komiRoute || control.dataset.komiTab) === view) {
        control.setAttribute('aria-current','page');
      } else control.removeAttribute('aria-current');
    });
    showFlower?.(view === 'home' && !partyOpen);
    if (!initialSelection && !indicatorFrame) {
      indicatorFrame = requestAnimationFrame(() => {
        indicatorFrame = 0;
        bars.forEach(alignIndicator);
      });
    }
  }
  window.KomiMobileNav = {syncSelectedTabs};
  if (party) new MutationObserver(syncSelectedTabs).observe(party,{attributes:true,attributeFilter:['class']});
  syncSelectedTabs();

  const menus = header.querySelectorAll('[data-komi-layout-menu]');
  const navigation = header.querySelector('#komiLayoutNavigation');
  if (!menus.length || !navigation) return;
  header.addEventListener('click', event => {
    const menu = event.target.closest('[data-komi-layout-menu]');
    if (!menu || navigation.open) return;
    navigation.showModal();
    menu.setAttribute('aria-expanded', 'true');
  });
  navigation.addEventListener('close', () => {
    if (!navigation.open) menus.forEach(menu => menu.setAttribute('aria-expanded', 'false'));
  });
  navigation.addEventListener('click', event => {
    if (event.target === navigation || event.target.closest('[data-komi-nav-close]')) {
      navigation.close();
      return;
    }
    if (event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        event.target.closest('.komi-layout-navigation-links > :is(a, button)')) navigation.close();
  });
})();
