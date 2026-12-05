/* Sync the one persistent header on all screen sizes. */
(() => {
  'use strict';
  const nav = document.querySelector('#mainAppLayoutContainer > header .komi-journey-nav');
  if (!nav) return;
  const party = document.getElementById('watchPartyModal');
  const routes = [...nav.querySelectorAll(':scope > :is(a,button)')];
  if (/Mac|iPhone|iPad/.test(navigator.platform || '')) document.documentElement.classList.add('komi-mac-shortcut');
  function syncSelectedTabs() {
    const view = typeof currentView === 'string' ? currentView : '';
    const partyOpen = party?.classList.contains('active') || false;
    routes.forEach(control => {
      const isParty = control.dataset.komiClick === 'watch-party';
      if (isParty) {
        control.setAttribute('aria-pressed', String(partyOpen));
      } else if (!partyOpen && control.dataset.komiRoute === view) {
        control.setAttribute('aria-current','page');
      } else control.removeAttribute('aria-current');
    });
  }
  window.KomiMobileNav = {syncSelectedTabs};
  if (party) new MutationObserver(syncSelectedTabs).observe(party,{attributes:true,attributeFilter:['class']});
  syncSelectedTabs();
})();
