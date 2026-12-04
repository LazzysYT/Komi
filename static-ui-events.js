/* Static HTML actions: one strict allowlist, never eval/Function.
 * Event delegation works for the lazy admin editor after role verification.
 * Can be kept unchanged when CSP script-src-attr is eventually 'none'.
 */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  function sound() { if (typeof playSound === 'function') playSound(); }
  function withSound(callback) { sound(); return callback(); }
  function act(kind, action, event, element) {
    switch (kind + ':' + action) {
      case 'click:nav-home': return withSound(() => navigate('home'));
      case 'click:nav-catalog': return withSound(() => navigate('catalog'));
      case 'click:nav-mine': return withSound(() => navigate('mine'));
      case 'click:remove-genre': return komiChooseCatalogGenre('Все');
      case 'click:open-my-lists':
        if (!currentUser) return;
        openProfile(currentUser.username);
        profilePageSection = 'anime';
        return render();
      case 'click:home-quick-filters-all':
        // Preserve the native link for JavaScript-off and modifier-key navigation.
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        return komiOpenFullCatalogFilters();
      case 'click:notifications': return withSound(() => toggleNotifications());
      case 'click:notifications-read': return markNotificationsRead();
      case 'click:daily-checkin': return komiDailyActivityCheckin();
      case 'click:random': return withSound(() => randomAnimeWithAnimation());
      case 'click:watch-party': return withSound(() => openWatchPartyHub());
      case 'click:admin-panel': return withSound(() => openAdminPanel());
      case 'click:anime-add': return withSound(() => openAddModal());
      case 'click:shop': return openAniCoinShop();
      case 'click:collection': return withSound(() => navigate('collection'));
      case 'click:premium': return withSound(() => navigate('premium'));
      case 'click:friends': return withSound(() => toggleFriendsDrawer());
      case 'click:friends-all-open':
      case 'click:friends-mine-open':
        openFriendsDrawer();
        return setFriendsDrawerTab(action === 'friends-all-open' ? 'all' : 'friends');
      case 'click:community-chats': return withSound(() => openWatchPartyHub());
      case 'click:partners': return withSound(() => navigate('partners'));
      case 'click:profile': return withSound(() => {
        if (typeof currentUser !== 'undefined' && currentUser) {
          return openProfile(currentUser.username);
        }
        return openAuthModal('login');
      });
      case 'click:friends-close': return closeFriendsDrawer();
      case 'click:friends-login': closeFriendsDrawer(); return openAuthModal('login');
      case 'click:friends-retry': return loadKomiCommunityProfiles();
      case 'click:friends-all': return setFriendsDrawerTab('all');
      case 'click:friends-following': return setFriendsDrawerTab('friends');
      case 'click:anime-close': return withSound(() => closeAddModal());
      case 'click:anime-search': return searchAnimeFromAPI();
      case 'click:anime-import': return importTopSeasonalAnime();
      case 'click:episode-add': return withSound(() => addEpisodeField());
      case 'click:sound': return sound();
      case 'click:auth-close': return withSound(() => closeAuthModal());
      case 'click:auth-login': return withSound(() => switchAuthTab('login'));
      case 'click:auth-register': return withSound(() => switchAuthTab('register'));
      case 'click:auth-google': return showGoogleAuthInfo();
      case 'click:random-try': return randomAnimeWithAnimation();
      case 'click:random-close': return closeKomiRoulette();
      case 'input:search-input': return handleInstantSearch(element.value);
      case 'input:friends-search': return renderFriendsDrawer();
      case 'focus:search-focus': return showSearchDropdown();
      case 'error:poster-error': return komiCardPosterFallback(element);
      case 'submit:anime-submit': return saveAnimeForm(event);
      case 'submit:login-submit': return handleLoginSubmit(event);
      case 'submit:register-submit': return handleRegisterSubmit(event);
      default: return undefined;
    }
  }
  function delegate(kind, event) {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    const el = target.closest('[data-komi-' + kind + ']');
    if (!el) return;
    const action = el.getAttribute('data-komi-' + kind);
    if (!action) return;
    const result = act(kind, action, event, el);
    if (result && typeof result.then === 'function')
      result.catch(error => console.error('Komi UI action failed:',kind,action,error));
  }
  for (const type of ['click','input','submit','focus','error'])
    document.addEventListener(type, event=>delegate(type,event), type==='focus'||type==='error');
  document.querySelector('.komi-hub-overlay')?.addEventListener('click', event => {
    const route = event.target.closest('[data-komi-route]')?.dataset.komiRoute;
    if (!route || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(route);
  });
  const masthead = document.querySelector('.komi-journey-nav');
  if (masthead) {
    const icon = target => target?.closest?.('a[aria-label],button[aria-label]');
    for (const type of ['pointerout','focusout']) masthead.addEventListener(type, event => {
      const control = icon(event.target);
      if (control && !control.contains(event.relatedTarget)) control.removeAttribute('data-komi-tip-dismissed');
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      const control = masthead.querySelector(':is(a,button):focus-visible') ?? masthead.querySelector(':is(a,button):hover');
      control?.setAttribute('data-komi-tip-dismissed','');
    });
  }
  const quickAccess = document.getElementById('komiQuickAccess');
  if (quickAccess) {
    const menu = quickAccess.closest('details');
    const trigger = document.getElementById('komiQuickAccessTrigger');
    const phoneTrigger = document.getElementById('sideMenuBtn');
    let opener = trigger;
    function closeQuickAccess() {
      if (!quickAccess.open) return;
      quickAccess.close();
      menu.open = false;
      trigger.setAttribute('aria-expanded', 'false');
      phoneTrigger?.setAttribute('aria-expanded', 'false');
      opener.focus({preventScroll:true});
    }
    function openQuickAccess(event) {
      event.preventDefault();
      if (quickAccess.open) return;
      opener = event.currentTarget;
      menu.open = true;
      quickAccess.showModal();
      trigger.setAttribute('aria-expanded', 'true');
      phoneTrigger?.setAttribute('aria-expanded','true');
    }
    trigger.addEventListener('click', openQuickAccess);
    phoneTrigger?.addEventListener('click', openQuickAccess);
    quickAccess.addEventListener('cancel', event => {
      event.preventDefault();
      closeQuickAccess();
    });
    quickAccess.addEventListener('click', event => {
      if (event.target === quickAccess || event.target.closest('[data-komi-quick-close]')) closeQuickAccess();
    });
    quickAccess.addEventListener('click', event => {
      if (event.target.closest('[data-komi-click],[data-komi-onclick],[data-community-launch],.komi-tools-premium')) closeQuickAccess();
    }, true);
  }
  // An image may have failed before this script attached the capturing error listener.
  for (const image of document.querySelectorAll('img[data-komi-error="poster-error"]')) {
    if (image.complete && image.naturalWidth===0 && typeof komiCardPosterFallback === 'function')
      komiCardPosterFallback(image);
  }
})();
