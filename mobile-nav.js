/* Sync the app's navigation controls with the current view. */
(() => {
  'use strict';
  const header = document.getElementById('komiMasthead');
  if (!header) return;
  const party = document.getElementById('watchPartyModal');
  const routes = [...header.querySelectorAll(':is(.komi-journey-nav,.komi-bottom-nav,.komi-layout-navigation-links) > :is(a,button)')];
  if (/Mac|iPhone|iPad/.test(navigator.platform || '')) document.documentElement.classList.add('komi-mac-shortcut');
  function syncSelectedTabs() {
    const pathView = location.pathname === '/catalog' ? 'catalog' : location.pathname === '/profile' ? 'profile'
      : location.pathname === '/shop' ? 'shop' : location.pathname === '/' && location.hash === '#mine' ? 'mine'
      : location.pathname === '/' ? 'home' : '';
    const view = typeof currentView === 'string' ? currentView : pathView;
    const partyOpen = party?.classList.contains('active') || false;
    routes.forEach(control => {
      const isParty = control.dataset.komiClick === 'watch-party';
      if (isParty) {
        control.setAttribute('aria-pressed', String(partyOpen));
      } else if (!partyOpen && (control.dataset.komiRoute || control.dataset.komiTab) === view) {
        control.setAttribute('aria-current','page');
      } else control.removeAttribute('aria-current');
    });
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
