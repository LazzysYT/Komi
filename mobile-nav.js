/* Navigation shared by the app and the standalone title and studio pages. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  const shell = document.getElementById('mainAppLayoutContainer');
  if (!shell && !document.body.hasAttribute('data-komi-standalone-nav')) return;
  const small = matchMedia('(max-width: 767px)');
  const tabs = [
    ['home','Главная','house','/'],
    ['catalog','Каталог','library-big','/catalog'],
    ['party','Watch Party','tv','/?watch-party=1'],
    ['mine','Списки','bookmark','/#mine'],
    ['profile','Профиль','user','/profile']
  ];
  const bar = document.createElement('nav');
  bar.className = 'komi-mobile-bar';
  bar.setAttribute('aria-label','Нижняя навигация');
  const pill = document.createElement('span');
  pill.className = 'komi-mobile-bar-pill';
  pill.setAttribute('aria-hidden','true');
  bar.append(pill);
  const ns = 'http://www.w3.org/2000/svg';
  const controls = tabs.map(([key,label,icon,href])=>{
    const action = shell && (key==='party' || key==='profile');
    const control = document.createElement(action?'button':'a');
    if (action) {
      control.type = 'button';
      control.dataset.komiClick = key==='party'?'watch-party':'profile';
      if (key==='party') {
        control.setAttribute('aria-controls','watchPartyModal');
        control.setAttribute('aria-haspopup','dialog');
      }
    } else control.href = href;
    if (shell && !action) control.dataset.komiRoute = key;
    control.dataset.komiMobileTab = key;
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('focusable','false');
    const sprite = document.createElementNS(ns,'use');
    sprite.setAttribute('href','/assets/navigation-icons.svg#'+icon);
    svg.append(sprite);
    const caption = document.createElement('span');
    caption.textContent=label;
    control.append(svg,caption);
    bar.append(control);
    return control;
  });
  document.body.append(bar);
  document.body.classList.add('komi-has-mobile-bar');
  const party = document.getElementById('watchPartyModal');
  const account = document.getElementById('komiJourneyAccount');

  function syncSelectedTabs() {
    const view = typeof currentView === 'string' ? currentView : shell && location.pathname==='/' ?
      location.hash==='#mine'?'mine':'home' : '';
    for (const link of document.querySelectorAll('.komi-journey-nav [data-komi-route]')) {
      if (link.dataset.komiRoute === view) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    const partyOpen = party?.classList.contains('active') || false;
    const index = tabs.findIndex(tab=>tab[0]===(partyOpen?'party':view));
    for(const [i,control] of controls.entries()){
      if(i===index) control.setAttribute('aria-current','page');
      else control.removeAttribute('aria-current');
    }
    bar.classList.toggle('has-selection',index>=0);
    if(index>=0)bar.style.setProperty('--komi-tab-index',index);
  }
  function syncHeader() {
    account?.setAttribute('aria-label',small.matches?'Быстрый доступ':'Профиль');
    account?.querySelector('.komi-profile-icon use')?.setAttribute('href',
      '/assets/navigation-icons.svg#'+(small.matches?'menu':'user'));
  }
  if (shell) window.KomiMobileNav = {syncSelectedTabs};
  if (party) new MutationObserver(syncSelectedTabs).observe(party,{attributes:true,attributeFilter:['class']});
  if(shell) bar.addEventListener('click',event=>{
    const route=event.target.closest('[data-komi-route]')?.dataset.komiRoute;
    if (!route || typeof navigate!=='function' || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(route);
  });
  small.addEventListener('change',syncHeader);
  syncHeader();
  syncSelectedTabs();
})();
