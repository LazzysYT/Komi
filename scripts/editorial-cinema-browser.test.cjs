'use strict';
const {test} = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(__dirname,'..');
const origin = 'https://komi-editorial.test';
const image='/assets/hero/daily/61316-f7StpjhGI5xdIecti2jQkQY38ovv2.webp';
const sample=[
 {id:'990001',shikimoriId:990001,title:'Белый свет над городом',poster:origin+image,year:'2026',type:'tv',shikiRating:9.07,episodeCount:8,syncStatus:'synced',genres:['Экшен']},
 {id:'990002',shikimoriId:990002,title:'Без обложки',poster:'',year:'2026',type:'tv',shikiRating:8.32,episodeCount:2,syncStatus:'synced',genres:['Драма']}
];
test('editorial hero and cards preserve navigation, quick actions and artwork on desktop and touch', {timeout:60000},async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
 try{
 for (const [width,hasTouch,reducedMotion] of [[1440,false,'no-preference'],[390,true,'reduce']]){
  const p=await b.newPage({viewport:{width,height:930},hasTouch,reducedMotion});
  p.setDefaultTimeout(7500);
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==origin) return r.abort();
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:[]});
   if(u.pathname.startsWith('/anime/'))return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Тайтл</title><h1>Информация об аниме</h1>'});
   const rel=['/','/catalog'].includes(u.pathname)?'index.html':u.pathname.slice(1);
   const f=path.resolve(root,rel);
   if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()) return r.fulfill({status:404});
   return r.fulfill({path:f});
  });
  await p.goto(origin,{waitUntil:'load'});
  await p.evaluate(items=>{
   const originals=window.KomiHomeSeed;
   animeList=[...originals.map(a=>({...a,syncStatus:'synced'})),...items];
   komiHomeCatalogReady=true;
   catalogInitialLoadComplete=true;
   currentUser={username:'editorial-fixture',authUserId:'editorial-fixture'};
   komiStartupHomeCommitted=true;
   ++komiCatalogRevision;
   render();
   window.chosen=null;
   window.setAnimeStatus=(animeId,status)=>{window.chosen={animeId,status};};
  },sample);
  const nav=p.getByRole('navigation',{name:'Основная навигация'});
  a.equal(await nav.locator(':scope > :is(a,button) > svg').count(),5);
  const navBox=await nav.boundingBox();
  if(hasTouch){ a.ok(navBox.y>800,JSON.stringify(navBox)); a.ok(navBox.y+navBox.height>=929); }
  else a.ok(navBox.y<100);
  const hero=p.locator('#heroSlider');
  await hero.locator('.hero-slide.active').waitFor();
  a.equal(await hero.locator('.hero-slide').count(),5);
  a.equal(await hero.locator('[data-komi-hero-counter]').textContent(),'01 / 05');
  a.ok(await hero.locator('.hero-slide.active .hero-meta').evaluate(el=>!!(el.compareDocumentPosition(el.parentElement.querySelector('h2'))&Node.DOCUMENT_POSITION_FOLLOWING)));
  a.equal(await hero.locator('.hero-slide.active .line-clamp-3').count(),1);
  a.equal(await hero.locator('.hero-slide.active .komi-hub-description').evaluate(el=>getComputedStyle(el).webkitLineClamp),'2');
  a.equal(await hero.locator('[data-komi-quick-status]').count(),0);
  const heroToggle=hero.locator('.hero-slide.active [data-plan-id]');
  await heroToggle.click();

  a.equal((await p.evaluate(()=>window.chosen)).status,'В планах');
  await p.keyboard.press('Control+k');
  await p.locator('#searchInput').fill('Белый свет над городом');
  const result=p.locator('#searchDropdown .komi-search-catalog-row').filter({has:p.locator('[data-komi-search-anime-id="990001"]')});
  await result.waitFor();
  const searchPoster=await result.locator('.komi-search-poster').boundingBox();
  a.ok(Math.abs(searchPoster.width/searchPoster.height-2/3)<.035);
  a.equal(await result.locator('.komi-search-card-rating').textContent(),'★ 9.1');
  a.equal(await result.locator('.komi-search-card-meta').textContent(),'2026 · Сериал · 8 сер.');
  a.equal(await result.locator('.search-dropdown-item button').count(),0);
  const searchQuick=result.getByRole('button',{name:'В список: Белый свет над городом'});
  await searchQuick.click();
  await result.getByRole('button',{name:'Просмотрено',exact:true}).click();
  a.deepEqual(await p.evaluate(()=>window.chosen),{animeId:'990001',status:'Просмотрено'});
  a.equal(await searchQuick.getAttribute('aria-expanded'),'false');
  await p.evaluate(()=>{
   window.KomiHybridSearch.closeHeaderSearch(false);
   userAnimeStatuses[currentUser.username]={'990001':'Смотрю','990002':'В планах'};
   navigate('mine');
  });
  const watching=p.locator('#komiLibraryLists [data-library-tab="Смотрю"]');
  await watching.waitFor();
  a.match(await watching.textContent(),/Смотрю 1/);
  const localProgress=p.locator('#komiLibraryLists [data-library-progress]');
  const increase=localProgress.getByRole('button',{name:'Увеличить число просмотренных серий'});
  await increase.click();
  a.equal(await localProgress.locator('output').textContent(),'Серия 1 из 8');
  a.equal(await localProgress.locator('progress').evaluate(el=>el.value),1);
  a.equal(await localProgress.locator('progress').evaluate(el=>el.max),8);
  a.match(await localProgress.textContent(),/Ручной счётчик на этом устройстве/);
  a.deepEqual(await p.evaluate(()=>{
   const key=document.querySelector('[data-library-progress]').dataset.libraryProgress;
   return {saved:localStorage.getItem(key),player:window.KomiPlayerUX?.readWatched(currentUser.authUserId,'990001')?.length||0};
  }),{saved:'1',player:0});
  await p.mouse.move(1,1);
  await p.evaluate(()=>{
   // Verify the empty Add menu independently after the manual-progress fixture.
   userAnimeStatuses[currentUser.username]={};
   navigate('catalog');
  });
  const isekaiOptions=p.locator('select option').filter({hasText:/^Ис[еэ]кай$/});
  a.deepEqual(await isekaiOptions.allTextContents(),['Исекай']);

  const card=p.locator('.komi-editorial-card[data-komi-anime-id="990001"]');
  await card.waitFor();
  const thumb=card.locator('.komi-discovery-poster');
  const rect=await thumb.boundingBox();
  a.ok(Math.abs(rect.width/rect.height-2/3)<.015);
  a.equal(await card.locator('.komi-discovery-rating').textContent(),'★ 9.1');
  a.equal(await card.locator('.komi-discovery-copy small').textContent(),'2026 · Сериал');
  a.equal(await card.locator('.stream-episodes').textContent(),'8 сер.');
  const missing=p.locator('.komi-editorial-card[data-komi-anime-id="990002"] img');
  await p.waitForFunction(()=>document.querySelector('.komi-editorial-card[data-komi-anime-id="990002"] img')?.dataset.komiPosterState==='fallback');
  a.ok((await missing.getAttribute('src')).endsWith('/anime-artwork.svg'));
  const panel=card.locator('.komi-poster-overlay');
  const toggle=card.getByRole('button',{name:'В список: Белый свет над городом'});
  await card.scrollIntoViewIfNeeded();
  if(hasTouch) await card.locator("[data-komi-card-actions]").tap(); else await card.hover();
  await toggle.waitFor();
  a.equal(await card.locator('[data-komi-quick-status]').count(),0);
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('.komi-editorial-card[data-komi-anime-id="990001"] .komi-poster-overlay')).opacity==="1");
  a.equal(await panel.evaluate(el=>Number(getComputedStyle(el).opacity)),1);
  if(!hasTouch){
   await card.locator('a.komi-discovery-card').hover();
   await panel.getByRole('button',{name:/Смотреть/}).waitFor();
   a.equal(await panel.getByRole('link',{name:/Подробнее/}).count(),0);
   a.equal(await card.locator('a.komi-discovery-card').getAttribute('href'),'/anime/990001');
   await toggle.press('Enter');
  }else {
   a.ok(await panel.getByRole('button',{name:/Смотреть/}).isVisible());
   await toggle.tap();
  }
  a.deepEqual(await card.locator('[data-komi-quick-status]').allTextContents(),['Смотрю','В планах','Просмотрено']);
  await card.getByRole('button',{name:'Смотрю',exact:true}).click();
  a.equal(await card.locator('[data-komi-quick-status]').count(),0);
  a.deepEqual(await p.evaluate(()=>window.chosen),{animeId:'990001',status:'Смотрю'});
  if(!hasTouch) await card.locator('.komi-discovery-poster').hover();
  else if(!await toggle.isVisible()) await card.locator('[data-komi-card-actions]').tap();
  await toggle.click();
  await p.keyboard.press('Escape');
  a.equal(await toggle.getAttribute('aria-expanded'),'false');
  a.equal(await toggle.evaluate(el=>el===document.activeElement),true);
  a.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(hasTouch) await card.locator('.komi-discovery-poster').tap();
  else await card.locator('a.komi-discovery-card').press('Enter');
  await p.waitForURL(origin+'/anime/990001');
  await p.close();
 }
 }finally{await b.close();}
});

test('selected list statuses stay visible without hover and use the same menu on touch and desktop', {timeout:60000},async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
 const records=[...sample,{...sample[0],id:'990003',shikimoriId:990003,title:'Третий тайтл'}];
 const intersects=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
 try{
  for(const [width,hasTouch] of [[320,true],[390,true],[1440,false]]){
   const p=await b.newPage({viewport:{width,height:870},hasTouch,reducedMotion:'reduce'});
   p.setDefaultTimeout(7500);
   await p.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin) return r.abort();
    if(u.pathname.startsWith('/api/'))return r.fulfill({json:[]});
    const file=path.resolve(root,['/','/catalog'].includes(u.pathname)?'index.html':u.pathname.slice(1));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.fulfill({status:404});
    return r.fulfill({path:file});
   });
   await p.goto(origin+'/catalog',{waitUntil:'load'});
   await p.evaluate(items=>{
    animeList=items;
    currentView='catalog';
    komiHomeCatalogReady=catalogInitialLoadComplete=komiCatalogDubsLive=true;
    ++komiCatalogRevision;
    currentUser={username:'fixture',authUserId:'fixture-owner'};
    userAnimeStatuses.fixture={'990001':'Смотрю','990002':'В планах','990003':'Просмотрено'};
    setAnimeStatus=(id,status)=>{
     const statuses=userAnimeStatuses.fixture;
     if(!status||statuses[id]===status)delete statuses[id];else statuses[id]=status;
     render();
    };
    render();
   },records);
   await p.mouse.move(1,1);
   const c=id=>p.locator('.komi-editorial-card[data-komi-anime-id="'+id+'"]');
   const pin=id=>c(id).locator('[data-komi-poster-status] button[data-komi-quick-open]');
   const expected=[['990001','watching','Смотрю','rgba(16, 17, 24, 0.88)'],['990002','planned','В планах','rgba(16, 17, 24, 0.88)'],['990003','completed','Просмотрено','rgba(16, 17, 24, 0.88)']];
   for(const [id,kind,label,color] of expected){
    const tile=c(id),toggle=pin(id);
    await toggle.waitFor();
    a.equal(await toggle.getAttribute('data-komi-status-kind'),kind);
    a.equal(await toggle.getAttribute('title'),label);
    a.match(await toggle.getAttribute('aria-label'),/^Смотрю: |^В планах: |^Просмотрено: /);
    a.equal(await toggle.evaluate(el=>getComputedStyle(el).backgroundColor),color);
    a.equal(await toggle.evaluate(el=>Number(getComputedStyle(el).opacity)),1);
    a.equal(await tile.locator('[data-komi-quick-open]').count(),1);
    const rect=await toggle.boundingBox(),rating=await tile.locator('.komi-discovery-rating').boundingBox();
    a.ok(rect.width>=32 && rect.width<=40 && rect.width===rect.height);
    a.equal(intersects(rect,rating),false,JSON.stringify({width,id,rect,rating}));
    const poster=await tile.locator('.komi-discovery-poster').boundingBox();
    a.ok(rect.x>=poster.x && rect.y>=poster.y && rect.y+rect.height<=poster.y+poster.height+1);
   }
   const tile=c('990001'),toggle=pin('990001'),url=p.url();
   await (hasTouch?toggle.tap():toggle.click());
   a.equal(p.url(),url);
   const menu=tile.getByRole('group',{name:'Выбрать статус'});
   a.deepEqual(await menu.locator('[aria-pressed=true]').allTextContents(),['Смотрю']);
   a.equal(await menu.locator('[data-komi-quick-status="Смотрю"]').evaluate(e=>{
    const r=e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   }),true);
   await (hasTouch?toggle.tap():toggle.click());
   a.equal(await menu.count(),0);
   await (hasTouch?toggle.tap():toggle.click());
   await menu.getByRole('button',{name:'Убрать из списка'}).click();
   a.equal(p.url(),url);
   const plus=tile.getByRole('button',{name:'В список: Белый свет над городом'});
   if(hasTouch) await tile.locator("[data-komi-card-actions]").tap(); else await tile.hover();
   await plus.waitFor();
   a.equal(await plus.getAttribute('data-komi-status-kind'),null);
   a.equal(await plus.locator('path').getAttribute('d'),'M12 5v14M5 12h14');
   // No pinned indicators can persist across logout or a later guest render.
   await p.evaluate(()=>{currentUser=null;window.KomiCardStatus.refresh();});
   a.equal(await p.locator('[data-komi-poster-status] [data-komi-status-kind]').count(),0);
   await p.evaluate(()=>{
    currentUser={username:'fixture',authUserId:'fixture-owner'};
    userAnimeStatuses.fixture['990001']='Смотрю';
    userFavorites.fixture={'990002':'Избранное'};
    navigate('mine');
   });
   const library=p.locator('#komiLibraryLists');
   a.equal(await library.locator('[data-library-tab="Смотрю"] span').textContent(),'1');
   a.equal(await library.locator('[data-library-tab="Любимое"] span').textContent(),'1');
   const progress=library.locator('progress');
   a.deepEqual(await progress.evaluate(el=>[el.value,el.max]),[0,8]);
   await library.getByRole('button',{name:'Увеличить число просмотренных серий'}).click();
   a.deepEqual(await progress.evaluate(el=>[el.value,el.max]),[1,8]);
   await library.locator('[data-library-tab="Любимое"]').click();
   a.equal(await library.locator('article[data-komi-anime-id="990002"]').count(),1);
   await library.locator('[data-library-tab="Смотрю"]').click();
   a.deepEqual(await progress.evaluate(el=>[el.value,el.max]),[1,8]);
   await library.getByRole('button',{name:'Уменьшить число просмотренных серий'}).click();
   a.deepEqual(await progress.evaluate(el=>[el.value,el.max]),[0,8]);
   console.log('PASS saved states, no overlap, reopen, removal and logout at '+width+'px');
   await p.close();
  }
 }finally{await b.close();}
});

test('fresh episode and title cards share list status without taking over playback navigation', {timeout:70000},async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
 const id='34798', title='Лагерь на свежем воздухе';
 const target=origin+'/anime/'+id+'?season=2&episode=8#player';
 try{
  for(const [width,hasTouch] of [[320,true],[390,true],[1440,false]]){
   const p=await b.newPage({viewport:{width,height:900},hasTouch,reducedMotion:'reduce'});
   p.setDefaultTimeout(10000);
   await p.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin) return r.abort();
    if(u.pathname.startsWith('/api/'))return r.fulfill({json:[]});
    if(u.pathname.startsWith('/anime/'))return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Серия</title>'});
    const file=path.resolve(root,u.pathname==='/'?'index.html':u.pathname.slice(1));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.fulfill({status:404});
    return r.fulfill({path:file});
   });
   await p.goto(origin,{waitUntil:'load'});
   await p.evaluate(({id,title})=>{
    // Replace the public fixture without reusing shelves from the page's boot catalogue.
    const renderHome=KomiHomeDiscovery.render;
    KomiHomeDiscovery.render=context=>renderHome({...context,freezePublic:false});
    document.documentElement.classList.add('komi-winter');
    const recent={id,title,shikimoriId:Number(id),year:2018,type:'tv',episodeCount:8,
      syncStatus:'synced',lastEpisodeNumber:8,lastEpisodeSeason:2,
      lastEpisodeAddedAt:new Date(Date.now()-60000).toISOString(),shikiRating:9.99};
    animeList=[recent,...window.KomiHomeSeed.filter(anime=>String(anime.id)!==id)];
    currentUser={username:'fresh-fixture',authUserId:'fresh-fixture'};
    userAnimeStatuses['fresh-fixture']={};
    komiHomeCatalogReady=catalogInitialLoadComplete=komiStartupHomeCommitted=true;
    ++komiCatalogRevision;
    window.freshStatusCalls=[];
    setAnimeStatus=(animeId,status)=>{
     window.freshStatusCalls.push([animeId,status]);
     const records=userAnimeStatuses['fresh-fixture'];
     if(!status||records[animeId]===status)delete records[animeId];else records[animeId]=status;
     render();
    };
    render();
   },{id,title});
   const fresh=p.locator('.komi-home-updated .komi-poster-card[data-komi-anime-id="'+id+'"]');
   const link=fresh.locator('a.komi-discovery-card');
   const ordinary=p.locator('.komi-home-winter .komi-editorial-card[data-komi-anime-id="'+id+'"]');
   await link.waitFor();
   a.equal(await link.getAttribute('href'),'/anime/'+id);
   const reveal=async()=>{
    if(!hasTouch) return link.hover();
    if(!await fresh.evaluate(el=>el.classList.contains("komi-actions-open"))) await fresh.locator('[data-komi-card-actions]').tap();
   };
   await reveal();
   const watch=fresh.locator('a.komi-catalog-watch');
   a.equal(await watch.getAttribute('href'),'/anime/'+id+'?season=2&episode=8#player');
   a.equal(await watch.getAttribute('aria-label'),'Смотреть: '+title+' · Серия 8');
   const recommended=p.locator('.komi-home-popular');
   await recommended.scrollIntoViewIfNeeded();
   await recommended.locator('.komi-editorial-card').first().waitFor();
   a.equal(await recommended.locator('[data-komi-anime-id="'+id+'"]').count(),0);
   await p.locator('.komi-home-winter').scrollIntoViewIfNeeded();
   await ordinary.waitFor();
   await fresh.scrollIntoViewIfNeeded();
   await reveal();
   const before=p.url();
   const plus=fresh.getByRole('button',{name:'В список: '+title,exact:true});
   const menu=fresh.getByRole('group',{name:'Выбрать статус'});
   await (hasTouch?plus.tap():plus.click());
   a.equal(await plus.getAttribute('aria-expanded'),'true');
   a.equal(p.url(),before);
   const blocked=await menu.getByRole('button').evaluateAll(options=>options.flatMap(el=>{
    const r=el.getBoundingClientRect();
    const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return el.contains(hit) ? [] : [{label:el.textContent, y:r.y, height:r.height, hit:hit?.className}];
   }));
   a.deepEqual(blocked,[], 'Every status choice must be tappable at '+width+'px');
   await (hasTouch?menu.locator('[data-komi-quick-status="Смотрю"]').tap():menu.locator('[data-komi-quick-status="Смотрю"]').click());
   await Promise.all([fresh,ordinary].map(el=>el.locator('[data-komi-status-kind="watching"]').waitFor()));
   a.equal(p.url(),before);
   const pinned=fresh.locator('[data-komi-status-kind="watching"]');
   await (hasTouch?pinned.tap():pinned.click());
   const selected=menu.locator('[data-komi-quick-status="Смотрю"]');
   a.equal(await selected.getAttribute('aria-pressed'),'true');
   await menu.getByRole('button',{name:'Убрать из списка'}).click();
   await Promise.all([fresh,ordinary].map(el=>el.locator('[data-komi-status-kind]').waitFor({state:'detached'})));
   a.deepEqual(await p.evaluate(()=>window.freshStatusCalls),[[id,'Смотрю'],[id,'']]);
   a.equal(p.url(),before);
   if(hasTouch) {await reveal(); await watch.tap();}
   else {
    await link.focus();
    a.ok(await watch.isVisible(),'Focusing the title reveals the episode action');
    await p.keyboard.press('Tab');
    a.ok(await watch.evaluate(el=>el===document.activeElement),'Tab reaches the episode action immediately after the title');
    await p.keyboard.press('Enter');
   }
   await p.waitForURL(target);
   console.log('PASS shared Fresh/Title status and exact episode navigation at '+width+'px');
   await p.close();
  }
 }finally{await b.close();}
});
