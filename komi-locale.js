(function(root) {
  'use strict';
  const server = typeof module === 'object' && module.exports;
  let uk = server ? require('./komi-uk') : root.KomiUkrainian || {};
  const attributes = ['aria-label','aria-description','aria-valuetext','title','placeholder','alt'];
  const plural = new Intl.PluralRules('uk');
  function field(data, names) {
    for (const name of names) if (typeof data?.[name] === 'string' && data[name].trim()) return data[name].trim();
    return '';
  }
  function media(data) {
    return {
      title:field(data,['title_ua','title_uk','titleUkrainian','titleUa','titleUk','ukrainian']).slice(0,240),
      description:field(data,['description_ua','description_uk','desc_ua','desc_uk','descriptionUkrainian','descriptionUa','descriptionUk','descUa','descUk']).slice(0,20000)
    };
  }
  const lookup = text => Object.hasOwn(uk,text) ? uk[text] : text;
  function phrase(text) {
    if (text.includes(' · ')) return text.split(' · ').map(phrase).join(' · ');
    if (Object.hasOwn(uk,text)) return uk[text];
    const pair = text.match(/^(.+?): (.+)$/u);
    if (pair) return lookup(pair[1].replace(/^До уровня /u,'До рівня '))+': '+lookup(pair[2]);
    return text
      .replace(/^До уровня (?=\d)/u,'До рівня ')
      .replace(/^С нами с /u,'З нами з ')
      .replace(/^Смотреть вместе с /u,'Дивитись разом із ')
      .replace(/^Смотреть /u,'Дивитись ')
      .replace(/^Продолжить просмотр /u,'Продовжити перегляд ')
      .replace(/^Постер аниме /u,'Постер аніме ')
      .replace(/^Серия (?=\d)/u,'Серія ')
      .replace(/^Уровень (?=\d)/u,'Рівень ')
      .replace(/(\d+)\s+(?:серий|серии|серия)(?!\p{L})/gu,(_,n)=>n+' '+({one:'серія',few:'серії',many:'серій'}[plural.select(+n)]||'серії'))
      .replace(/(\d+)\s+мин\.?/gu,'$1 хв')
      .replace(/^(.+?) ([·(]?\d[\d\s/.)+–-]*)$/u,(_,label,n)=>lookup(label)+' '+n)
      .replace(/^(\d{4}) (года|год)$/u,'$1 рік');
  }
  function translate(input) {
    const term = input.trim();
    if (!term || !/[а-яё]/iu.test(term)) return input;
    return input.replace(term,()=>phrase(term.replace(/\s+/gu,' ')));
  }
  if (server) {
    module.exports={translate,media,attributes};
    return;
  }

  const key='komi_lang';
  const legacy='komi.ui.language';
  let language=document.documentElement.lang==='uk'?'uk':'ru';
  try {
    const cookie=document.cookie.match(/(?:^|;\s*)komi_lang=(uk|ru)(?:;|$)/)?.[1];
    const saved=cookie||localStorage.getItem(key)||localStorage.getItem(legacy);
    if(saved==='uk'||saved==='ru') language=saved;
  } catch {}
  function remember(choice=language) {
    try { localStorage.setItem(key,choice);localStorage.setItem(legacy,choice); } catch {}
    try { document.cookie='komi_lang='+choice+'; Max-Age=31536000; Path=/; SameSite=Lax'+(location.protocol==='https:'?'; Secure':''); } catch {}
  }

  // Keep the exact source on each node. Translated labels never become keys,
  // option values, usernames, messages, subtitles or editable text.
  const originals=new WeakMap();
  const ignore='script,style,noscript,template,textarea,code,pre,[contenteditable],.anime-player,[data-komi-language],'+
    '[translate="no"],.komi-header-username,.profile-bio,[data-profile-field="display-name"],[data-profile-presence],.profile-title-badge,'+
    '.komi-comment-text,.komi-comment-body,.message-text,.chat-message-text,.komi-account-badge';
  function update(el,node,attr,initial) {
    const value=attr?el.getAttribute(attr):node.nodeValue;
    if(!value || !value.trim()) return;
    let map=originals.get(node);
    const prev=map?.get(attr);
    const source=initial??(prev?.display===value?prev.source:value);
    const replacement=!attr && el.dataset.komiUk;
    const mediaName=el.matches('.komi-discovery-copy strong,.komi-hub-title-text a,.komi-hub-description,.komi-home-release-copy strong,.komi-journey-detail article h1,.komi-title-description p,.profile-favorites strong,.profile-watch-info strong,.kcs-card-text strong,.komi-watch-page h1,.komi-watch-description');
    const display=language==='ru'?source:replacement||(mediaName?source:translate(source));
    if(!map){map=new Map();originals.set(node,map);}
    map.set(attr,{source,display});
    if(display===value) return;
    if(attr) el.setAttribute(attr,display);
    else {
      if(el.tagName==='OPTION'&&!el.hasAttribute('value')) el.value=source;
      node.nodeValue=display;
    }
  }
  function localize(el) {
    if(el.matches(ignore)) return;
    let source;
    if(el.hasAttribute('data-komi-source')){
      try {source=JSON.parse(el.dataset.komiSource);} catch {}
      el.removeAttribute('data-komi-source');
    }
    for(const attr of attributes) if(el.hasAttribute(attr)) update(el,el,attr,source?.[attr]);
    el.childNodes.forEach((node,i)=>{
      if(node.nodeType===3 && (node.nodeValue.trim()||source?.[i])) update(el,node,'',source?.[i]);
    });
  }
  function visit(section) {
    if(!section?.isConnected||section.closest(ignore)) return;
    localize(section);
    const walk=document.createTreeWalker(section,NodeFilter.SHOW_ELEMENT,
      el=>el.matches(ignore)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT);
    while(walk.nextNode()) localize(walk.currentNode);
  }
  function controls() {
    for(const host of document.querySelectorAll('header .komi-top-account')){
      let group=host.querySelector('[data-komi-language]');
      if(!group){
        group=document.createElement('div');
        group.className='komi-language-switch';
        group.dataset.komiLanguage='';
        group.setAttribute('role','group');
        for(const code of ['ru','uk']){
          const button=document.createElement('button');
          button.type='button';
          button.lang=code;
          button.dataset.lang=code;
          button.textContent=code==='uk'?'UA':'RU';
          button.setAttribute('aria-label',code==='uk'?'UA · Українська':'RU · Русский');
          button.addEventListener('click',()=>setLanguage(code));
          group.append(button);
        }
        host.prepend(group);
      }
      group.setAttribute('aria-label',language==='uk'?'Мова інтерфейсу':'Язык интерфейса');
      for(const button of group.children) {
        button.setAttribute('aria-pressed',String(button.dataset.lang===language));
        if(button.dataset.lang==='uk'){
          button.removeAttribute('title');
          button.setAttribute('aria-busy',String(loading && requested==='uk'));
        }
      }
    }
  }
  const observer=new MutationObserver(changes=>{
    const roots=new Set();
    for(const change of changes){
      if(change.type==='childList'){
        for(const node of change.addedNodes) roots.add(node.nodeType===1?node:node.parentElement);
      }else roots.add(change.target.nodeType===1?change.target:change.target.parentElement);
    }
    for(const el of roots){
      if(!el?.isConnected||roots.has(el.parentElement)) continue;
      visit(el);
    }
  });
  function paint() {
    observer.disconnect();
    document.documentElement.lang=language;
    controls();
    visit(document.body);
    visit(document.querySelector('title'));
    if(language==='uk')observer.observe(document.documentElement,{
      subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:attributes
    });
  }
  // Static information pages already supply the dictionary. On the app
  // shell request it once, only for a saved or explicitly selected locale.
  let loading=false, requested=language;
  function requestDictionary() {
    if(loading)return;
    loading=true;
    const script=document.createElement('script');
    script.src='/komi-uk.js?v=20261215-flower';
    script.onload=script.onerror=()=>{
      loading=false;
      script.remove();
      if(root.KomiUkrainian) uk=root.KomiUkrainian;
      if(requested!=='uk')return;
      if(root.KomiUkrainian) setLanguage('uk');
      else {
        controls();
        for(const button of document.querySelectorAll('[data-komi-language] [data-lang="uk"]')){
          button.title='Не вдалося завантажити переклад. Спробуйте ще раз.';
        }
      }
    };
    document.head.append(script);
    controls();
  }
  function setLanguage(value) {
    if(value!=='uk'&&value!=='ru')return;
    requested=value;
    if(value==='uk'&&!root.KomiUkrainian){
      // An immediate navigation must already request the Ukrainian SSR page.
      remember(value);
      requestDictionary();
      return;
    }
    language=value;
    remember();
    paint();
    root.dispatchEvent(new Event('komi-language-change'));
  }
  root.KomiLocale=Object.freeze({setLanguage,media,t:text=>language==='uk'?translate(text):text,get language(){return language;}});
  if(language==='uk'&&!root.KomiUkrainian){
    language=document.documentElement.lang==='uk'?'uk':'ru';
    requestDictionary();
  } else if(language==='uk'||document.documentElement.lang==='uk') {remember();paint();}
  else controls();
})(globalThis);
