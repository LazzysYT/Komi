/* Lightweight bridge from a crawlable /anime/:id SEO page into the Komi player.
 * The visible URL stays canonical; the main app consumes the tab-scoped intent.
 */
(function () {
  'use strict';
  const id = document.querySelector('meta[name="komi-anime-id"]')?.content || '';
  if (!/^[1-9][0-9]{0,11}$/.test(id)) return;
  if (typeof mountKomiSeoRelations === 'function')
    mountKomiSeoRelations(Number(id), document.getElementById('komiSeoRelations'));

  const poster = document.getElementById('komiSeoPoster');
  if (poster) {
    const backdrop = document.querySelector('.komi-title-backdrop img');
    const syncBackdrop = () => {
      if (backdrop && backdrop.getAttribute('src') !== poster.getAttribute('src'))
        backdrop.src = poster.src;
    };
    const direct = poster.getAttribute('data-poster-direct') || '';
    let triedDirect = false;
    const fallback = () => {
      if (poster.getAttribute('src') === '/anime-artwork.svg') return;
      if (!triedDirect && /^https:\/\//i.test(direct)) {
        triedDirect = true;
        poster.src = direct;
        syncBackdrop();
        return;
      }
      poster.src = '/anime-artwork.svg';
      syncBackdrop();
    };
    poster.addEventListener('error', fallback);
    poster.addEventListener('load', syncBackdrop);
    if (poster.complete && poster.naturalWidth === 0) fallback();
  }

  function openRequestedPlayer() {
    const wantsPlayer = location.hash.toLowerCase() === '#player' ||
      new URLSearchParams(location.search).get('autoplay') === '1';
    if (!wantsPlayer) return;

    const params = new URLSearchParams(location.search);
    const destination = new URLSearchParams({anime:id});
    const season = params.get('season'), episode = params.get('episode');
    if (/^[1-9][0-9]{0,5}$/.test(episode || '')) {
      if (/^[1-9][0-9]{0,5}$/.test(season || '')) destination.set('season',season);
      destination.set('episode',episode);
    }
    // Temporary same-tab handoff; the main application restores the canonical path.
    window.location.replace('/?' + destination.toString());
  }
  window.addEventListener('hashchange', openRequestedPlayer);
  openRequestedPlayer();
})();
