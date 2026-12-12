/* Lightweight bridge from a crawlable /anime/:id SEO page into the Komi player.
 * The visible URL stays canonical; the main app consumes the tab-scoped intent.
 */
(function () {
  'use strict';
  const id = document.querySelector('meta[name="komi-anime-id"]')?.content || '';
  if (!/^[1-9][0-9]{0,11}$/.test(id)) return;
  function openRequestedPlayer() {
    const wantsPlayer = location.hash.toLowerCase() === '#player' ||
      new URLSearchParams(location.search).get('autoplay') === '1';
    if (!wantsPlayer) return false;

    const params = new URLSearchParams(location.search);
    const destination = new URLSearchParams({anime:id});
    const season = params.get('season'), episode = params.get('episode');
    if (/^[1-9][0-9]{0,5}$/.test(episode || '')) {
      if (/^[1-9][0-9]{0,5}$/.test(season || '')) destination.set('season',season);
      destination.set('episode',episode);
    }
    // Temporary same-tab handoff; the main application restores the canonical path.
    window.location.replace('/?' + destination.toString());
    return true;
  }
  if (openRequestedPlayer()) return;
  window.addEventListener('hashchange', openRequestedPlayer);
  async function showStreamVoices(section) {
    if (!section) return;
    try {
      const response = await fetch('/anime/' + id + '?voices=1', {signal:AbortSignal.timeout(3000)});
      if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return;
      const names = await response.json();
      if (!Array.isArray(names) || !names.length) return;
      const list = section.querySelector('dd');
      const badges = names.map(name => {
        const badge = document.createElement('span');
        badge.textContent = name;
        return badge;
      });
      list.classList.add('komi-stream-voices');
      list.replaceChildren(...badges);
      section.hidden = false;
    } catch {
      // Preserve the title's fallback translation list on network failure.
    }
  }
  let mounted = false;
  function mountTitlePage() {
    if (mounted) return;
    mounted = true;
    if (typeof mountKomiSeoRelations === 'function')
      mountKomiSeoRelations(Number(id), document.getElementById('komiSeoRelations'));
    void showStreamVoices(document.getElementById('komiTitleVoices'));
    document.addEventListener?.('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const link = event.target.closest?.('a.action[href$="#player"]');
      if (!link || link.target && link.target !== '_self') return;
      const destination = new URL(link.href,location.origin);
      if (destination.origin !== location.origin || destination.pathname !== '/anime/' + id) return;
      event.preventDefault();
      destination.searchParams.set('autoplay','1');
      location.assign(destination.href);
    });

    const poster = document.getElementById('komiSeoPoster');
    if (poster) {
      const backdrop = document.querySelector('.komi-title-backdrop img');
      const frame = poster.closest?.('.komi-journey-detail-art');
      const finishPoster = () => frame?.removeAttribute('data-poster-loading');
      const syncBackdrop = () => {
        if (backdrop && backdrop.getAttribute('src') !== poster.getAttribute('src'))
          backdrop.src = poster.src;
      };
      const direct = poster.getAttribute('data-poster-direct') || '';
      let triedDirect = false;
      const fallback = () => {
        if (poster.getAttribute('src') === '/anime-artwork.svg') { finishPoster(); return; }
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
      poster.addEventListener('load', () => { syncBackdrop(); finishPoster(); });
      if (poster.complete) { if (poster.naturalWidth === 0) fallback(); else finishPoster(); }
    }
  }
  if (document.readyState === 'loading' ||
      (document.readyState === 'interactive' && typeof mountKomiSeoRelations !== 'function')) {
    document.addEventListener('DOMContentLoaded', mountTitlePage, {once:true});
    window.addEventListener('load', mountTitlePage, {once:true});
  } else mountTitlePage();
})();
