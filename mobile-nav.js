/* Komi mobile navigation.
 * Reuse the existing five primary rail actions at small breakpoints.
 * Extra actions are owned by the shared header disclosure.
 * No permissions or account state are written by this module.
 */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  function syncSelectedTabs() {
    const view = typeof currentView === 'string' ? currentView : 'home';
    const entries = [
      [document.getElementById('sideHomeBtn'), view === 'home'],
      [document.getElementById('sideCatalogBtn'), view === 'catalog'],
      [document.getElementById('sideMineBtn'), view === 'mine'],
      [document.querySelector('.komi-side-nav .komi-side-account'), view === 'profile']
    ];
    for (const [button, selected] of entries) {
      if (!button) continue;
      if (selected) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    for (const link of document.querySelectorAll('.komi-journey-nav [data-komi-route]')) {
      if (link.dataset.komiRoute === view) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
  }
  const main = document.getElementById('mainContainer');
  if (main) new MutationObserver(syncSelectedTabs).observe(main, {childList:true});
  syncSelectedTabs();
})();
