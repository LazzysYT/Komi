/* Sync the desktop and mobile views of the primary navigation. Only one is visible. */
(() => {
  'use strict';
  const header = document.getElementById('komiMasthead');
  if (!header) return;
  const party = document.getElementById('watchPartyModal');
  const routes = [...header.querySelectorAll(':is(.komi-journey-nav,.komi-bottom-nav) > :is(a,button)')];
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
})();
