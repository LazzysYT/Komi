/* Catalog first paint and route interaction with a public-only local fixture. */
'use strict';
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
const catalog=require('../api/catalog');
const root=path.resolve(__dirname,'..');
const rows=Array.from({length:55},(_,i)=>({shikimori_id:4001+i,data:{
  title:i===0?'Фильм для проверки':'Тестовый сериал '+i,
  year:2026,type:i===0?'movie':'tv',genres:[i===0?'Драма':'Комедия'],shikiRating:i===0?9.1:8,
  episodeCount:i===0?1:12,poster:'',syncStatus:'synced'
}}));
Object.assign(rows[1].data,{
  title:'Тестовый сериал с очень длинным названием для проверки высоты карточки каталога',
  episodeCount:68,mainEpisodeCount:64,extraEpisodeCount:4
});
Object.assign(rows[0].data,{englishTitle:'A Film for Verification',originalTitle:'検証映画',age_rating:'PG-13',status:'released'});
Object.assign(rows[1].data,{ageRating:'pg_13',releaseStatus:'ongoing'});
Object.assign(rows.at(-1).data,{episodeCount:0,syncStatus:'pending'});
const sdk=`
  window.catalogTables=[];
  const rows=${JSON.stringify(rows)};
  window.supabase={createClient(){return {
    auth:{getSession:()=>window.catalogGuestReady || Promise.resolve({data:{session:null}}),
      onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},
    async rpc(name){return name==='komi_verified_xp' ? {data:{xp:0,level:1}} : {data:null};},
    from(table){
      window.catalogTables.push(table);
      let start=0,limit=48;
      const query={
        select(){return query;}, order(){return query;},
        gt(key,id){start=id;return query;}, limit(count){limit=count;return query;},
        async abortSignal(){return {data:table.startsWith('komi_catalog_') ?
          rows.filter(row=>row.shikimori_id>start).slice(0,limit) : []};},
        upsert(data){window.catalogStatusWrite=data;return query;},
        single(){return new Promise(resolve=>{window.finishCatalogStatus=()=>resolve({data:window.catalogStatusWrite});});},
        then(resolve){resolve({data:[]});}
      };
      return query;
    }
  };}};
`;
function loadFixture(data) {
  animeList = data.map(({shikimori_id,data})=>({...data,id:String(shikimori_id)}));
  catalogInitialLoadComplete = komiCatalogSearchReady = komiHomeCatalogReady = komiCatalogDubsLive = true;
  catalogInitialLoadFailed = false;
  ++komiCatalogRevision;
  render();
}
const server=createServer(async (req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/catalog') {
    req.query=Object.fromEntries(url.searchParams);
    return catalog(req,res);
  }
  if (/^\/anime\/\d+$/.test(url.pathname))
    return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><title>Тайтл</title>');
  const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
  if(!file.startsWith(root+path.sep)){res.writeHead(404).end();return;}
  const mime={'.html':'text/html','.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml'}[path.extname(file)];
  try{res.setHeader('Content-Type',mime||'application/octet-stream');res.end(await readFile(file));}
  catch{res.writeHead(404).end();}
});
const style=node=>{
  const poster=node.querySelector('.komi-discovery-poster');
  const copy=node.querySelector('strong');
  const badge=node.querySelector('.komi-discovery-rating');
  return [getComputedStyle(poster).aspectRatio,getComputedStyle(poster).borderRadius,
    getComputedStyle(copy).fontSize,getComputedStyle(badge).borderRadius];
};
(async()=>{
 const realFetch=global.fetch;
 global.fetch=async url=>{
   assert.match(new URL(url).pathname,/^\/rest\/v1\/komi_catalog_(?:first_screen|cards)$/);
   return {ok:true,json:async()=>rows};
 };
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
  for(const width of [320,375,390,768,1440]){
   const touch=width<768;
   const sheetLayout=width<=768;
   const plain=await browser.newPage({javaScriptEnabled:false,viewport:{width,height:850}});
   await plain.route('https://**/*',r=>r.abort());
   await plain.goto(base);
   const homeStyle=await plain.locator('a.komi-discovery-card').first().evaluate(style);
   assert.deepEqual(homeStyle,['2 / 3','12px','15px','7px']);
   await plain.goto(base+'/catalog');
   const stat=plain.locator('.komi-catalog-card').first();
   assert.deepEqual(await stat.evaluate(style),homeStyle);
   assert.equal(await stat.locator('small').textContent(),'2026 · Фильм');
   assert.equal(await stat.locator('a.komi-discovery-card').getAttribute('href'),'/anime/4001');
   assert.equal(await plain.locator('[data-komi-anime-id="4002"] small').textContent(),'2026 · Сериал · 64 сер.');
   await plain.close();
   const page=await browser.newPage({viewport:{width,height:900},hasTouch:touch,isMobile:touch});
   const errors=[];
   page.on('pageerror',err=>errors.push(err.message));
   await page.route('https://**/*',r=>r.request().url().includes('cdn.jsdelivr.net/npm/@supabase/supabase-js@')
     ? r.fulfill({contentType:'application/javascript',body:sdk}) : r.abort());
   await page.goto(base+'/catalog',{waitUntil:'load'});
   await page.locator('#komiCatalogSearchInput').focus();
   await page.waitForFunction(()=>komiCatalogDubsLive && !!document.querySelector('#komiCatalogGrid > article'));
   await page.evaluate(()=>{
     openWatchModal=id=>{window.__watchedCard=id;};
   },rows);
   const list=page.locator('#komiCatalogGrid > article');
   const first=list.first();
   assert.equal(await list.count(),touch?24:48);
   assert.deepEqual(await first.evaluate(style),homeStyle);
   assert.equal(await first.locator('small').textContent(),'2026 · Фильм');
   assert.equal(await list.filter({has:page.locator('a.komi-discovery-card[href="/anime/4002"]')}).locator('small').textContent(),'2026 · Сериал');
   assert.equal(await list.locator('[href="/anime/4002"] .stream-episodes').textContent(),'64 сер.');
   assert.ok(await list.locator('a.komi-discovery-card[href="/anime/4002"]').evaluate(link=>{
     const title=link.querySelector('strong');
     const metadata=link.querySelector('small');
     return title.getBoundingClientRect().height<=2*parseFloat(getComputedStyle(title).lineHeight)+1 &&
       metadata.getBoundingClientRect().bottom<=link.getBoundingClientRect().bottom;
   }),'Long titles and metadata must fit the reserved card copy');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
   const cardTop=(await first.boundingBox()).y;
   assert.ok(cardTop<450,'The first card begins in the upper half of a 900px viewport, got '+cardTop);
   if (!sheetLayout) assert.ok(await page.locator('#komiCatalogGenre').evaluate(field=>{
     const style=getComputedStyle(field);
     const lineHeight=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.2;
     return field.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) >= lineHeight;
   }),'The desktop select must leave room for its full value');
   const quick=first.getByRole('button',{name:/В список:/});
   const watch=first.locator('.komi-catalog-watch');
   const overlay=first.locator('.komi-poster-overlay');
   const playAppearance=node=>[getComputedStyle(node).borderRadius,node.getBoundingClientRect().width];
   assert.equal(await first.locator('[data-komi-quick-open]').count(),1);
   assert.equal(await first.locator('[data-komi-quick-status]').count(),0);
   const signIn=first.getByRole('button',{name:/Войти, чтобы добавить в список/});
   async function showActions(card){
     if (touch) {
       const more=card.locator('[data-komi-card-actions]');
       if (!await card.evaluate(el=>el.classList.contains("komi-actions-open")) && await more.isVisible()) await more.tap();
     } else await card.hover();
   }
   await showActions(first);
   await signIn.click();
   assert.equal(await first.locator('[data-komi-quick-status]').count(),0);
   await page.locator('#authModal.active').waitFor();
   assert.match(await page.locator('#komiAuthIntroText').textContent(),/чтобы добавить аниме/);
   await page.locator('#authModal.active .komi-auth-close').click();
   assert.equal(await page.locator('#komiHideWatched').count(),0);
   assert.deepEqual(await page.evaluate(()=>window.catalogTables.filter(name=>
     /^(?:komi_anime_lists|komi_watch_progress|komi_favorites|komi_list_folders|komi_profiles|komi_premium_.+)$/.test(name))),[]);
   await page.evaluate(()=>{
     currentUser={authUserId:'catalog-fixture',username:'catalog-fixture'};
     userAnimeStatuses[currentUser.username]={};
     window.KomiCardStatus.refresh();
   });
   await showActions(first);
   await quick.click();
   const menu=first.getByRole('group',{name:/Выбрать статус/});
   assert.equal(await quick.getAttribute('aria-expanded'),'true');
   assert.deepEqual(await menu.getByRole('button').allTextContents(),['Смотрю','В планах','Просмотрено']);
   assert.equal(await menu.evaluate(n=>{
     const box=n.getBoundingClientRect();
     return box.x>=0&&box.right<=innerWidth&&box.y>=0&&box.bottom<=innerHeight;
   }),true);
   await quick.click();
   assert.equal(await menu.count(),0);
   await quick.press('Enter');
   assert.equal(await menu.isVisible(),true);
   await page.keyboard.press('Escape');
   assert.equal(await first.evaluate(el=>el.contains(document.activeElement)),true);
   if (touch) {
     await showActions(first);
     await watch.waitFor();
     assert.deepEqual(await watch.evaluate(playAppearance), ['50%', await page.evaluate(()=>Math.floor(Math.max(32,Math.min(innerWidth*.09,40))*64)/64)]);
     assert.match(await overlay.evaluate(node=>getComputedStyle(node).backgroundImage),/^linear-gradient/);
     assert.equal(await first.locator('a.komi-discovery-card').locator('button,a').count(),0);
     if (await watch.getAttribute('href')) {
       assert.equal(await watch.getAttribute('href'),'/anime/4001#player');
     } else {
       await watch.tap();
       assert.equal(await page.evaluate(()=>window.__watchedCard),'4001');
     }
   } else {
     await page.mouse.move(0,0);
     await page.keyboard.press('Tab');
     await first.locator('a.komi-discovery-card').focus();
     await watch.waitFor();
     await page.keyboard.press('Tab');
     assert.equal(await watch.evaluate(link=>link===document.activeElement),true);
     assert.deepEqual(await watch.evaluate(playAppearance), ['50%', 40]);
     assert.match(await overlay.evaluate(node=>getComputedStyle(node).backgroundImage),/^linear-gradient/);
     assert.equal(await watch.evaluate(node=>{
       const b=node.getBoundingClientRect();
       const art=node.closest('.komi-poster-card').querySelector('.komi-discovery-poster').getBoundingClientRect();
       return b.right <= art.right && b.bottom <= art.bottom && b.x >= art.x;
     }),true,'Quick play stays inside the poster bounds');
     // The photo's edge stays clickable while the overlay is visible.
     await first.locator('.komi-discovery-poster').hover({position:{x:12,y:56}});
     await watch.waitFor();
     if (await watch.getAttribute('href')) assert.equal(await watch.getAttribute('href'),'/anime/4001#player');
     else {
       await watch.click();
       assert.equal(await page.evaluate(()=>window.__watchedCard),'4001');
     }
   }
   if(process.env.KOMI_CAPTURE) await page.screenshot({path:process.env.KOMI_CAPTURE+'-'+width+'.png'});
   await first.evaluate(n=>{n.dataset.testInitial='kept'});
   await page.getByRole('button',{name:/Показать ещё/}).click();
   assert.equal(await list.count(),touch?48:55);
   if(touch) await page.getByRole('button',{name:/Показать ещё/}).click();
   const unplayable=list.filter({has:page.locator('a[href="/anime/4055"]')});
   assert.equal(await unplayable.count(),1);
   if(!touch) await unplayable.hover();
   assert.equal(await unplayable.locator('.komi-catalog-watch').count(),0);
   assert.equal(await unplayable.locator('.komi-poster-overlay').isVisible(),false);
   assert.equal(await list.first().getAttribute('data-test-initial'),'kept');
   // Presets and history are real client filters, not decorative controls.
   if(width===375||width===1440){
     await page.locator('[data-komi-preset="movies"]').click();
     assert.equal(await list.count(),1);
     assert.equal(new URL(page.url()).searchParams.get('type'),'Фильм');
     await page.locator('[data-komi-catalog-view="compact"]').click();
     assert.equal(await page.locator('#komiCatalogGrid').getAttribute('data-komi-view'),'compact');
     assert.equal(await page.locator('#komiCatalogGrid').evaluate(grid=>getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length),width===375?1:2);
     assert.equal(await page.locator('[data-komi-catalog-view="compact"]').getAttribute('aria-pressed'),'true');
     assert.equal(new URL(page.url()).searchParams.get('view'),'compact');
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
     await page.goBack();
     assert.equal(await page.locator('#komiCatalogGrid').getAttribute('data-komi-view'),'cards');
     await page.goBack();
     assert.equal(new URL(page.url()).searchParams.has('type'),false);
     await page.locator('[data-komi-preset="evening12"]').click();
     assert.equal(await list.filter({has:page.locator('a[href="/anime/4002"]')}).count(),0);
     assert.equal(await list.filter({has:page.locator('a[href="/anime/4001"]')}).count(),0);
     assert.ok(await list.count()>0);
     await page.locator('[data-komi-preset="best"]').click();
     assert.equal(new URL(page.url()).searchParams.get('collection'),'best');
     await page.locator('[data-komi-preset="ongoing2026"]').click();
     assert.deepEqual(await list.evaluateAll(nodes=>nodes.map(n=>n.dataset.komiAnimeId)),['4002']);
     await page.locator('[data-komi-preset="all"]').click();
   }
   await page.locator('#komiCatalogSearchInput').fill('Фильм для проверки');
   await page.waitForFunction(()=>document.querySelectorAll('#komiCatalogGrid > article').length===1);
   assert.deepEqual(await list.first().evaluate(style),homeStyle);
   await page.locator('#komiCatalogSearchInput').fill('ничего здесь не найдется');
   await page.waitForSelector('#komiCatalogGrid > .komi-catalog-empty');
   await page.locator('.komi-catalog-empty').getByRole('button',{name:'Сбросить фильтры',exact:true}).click();
   assert.equal(await list.count(),touch?24:48);
   if(sheetLayout){
     await page.locator('.komi-mobile-filter-trigger').click();
     const filters=page.getByRole('dialog',{name:'Фильтры каталога'});
     await filters.getByRole('combobox',{name:'Доступность',exact:true}).selectOption('movies');
     await filters.getByRole('button',{name:'Применить',exact:true}).click();
   }else {
     await page.getByRole('button',{name:/Все фильтры/}).click();
     await page.locator('#komiCatalogCategory').selectOption('movies');
   }
   assert.equal(await list.count(),1);
   assert.equal(await list.first().locator('a.komi-discovery-card').getAttribute('href'),'/anime/4001');
   await page.locator('#komiCatalogResetFilters').click();

   if(sheetLayout) {
     await page.locator('#komiCatalogMobileFilters').click();
     const filters=page.getByRole('dialog',{name:'Фильтры каталога'});
     assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).overflow),'hidden');
     await filters.getByLabel('Год от',{exact:true}).fill('2025');
     await filters.getByLabel('Год до',{exact:true}).fill('2026');
     await filters.getByLabel('Статус выхода').selectOption('released');
     await filters.getByLabel('Возрастной рейтинг').selectOption('pg13');
     await filters.getByLabel('Сортировка').selectOption('rating');
     await filters.getByRole('button',{name:'Применить'}).click();
     assert.notEqual(await page.evaluate(()=>getComputedStyle(document.documentElement).overflow),'hidden');
     assert.equal(await page.locator('.komi-catalog-filter-count').textContent(),'4');
   } else {
     if (await page.locator('#komiCatalogAdvanced').isHidden()) await page.locator('#komiCatalogMoreFilters').click();
     for (const [id,year] of [['komiCatalogYearFrom','2025'],['komiCatalogYearTo','2026']]) {
       await page.locator('#'+id).fill(year);
       await page.locator('#'+id).press('Tab');
     }
     await page.locator('#komiCatalogReleaseStatus').selectOption('released');
     await page.locator('#komiCatalogAgeRating').selectOption('pg13');
     await page.locator('#komiCatalogSort').selectOption('rating');
   }
   assert.equal(await list.count(),1);
   assert.equal(await list.first().getAttribute('data-komi-anime-id'),'4001');
   assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams),
     {yearFrom:'2025',yearTo:'2026',status:'released',age:'pg13',sort:'rating'});
   assert.equal(await page.locator('[data-komi-clear-filter]').count(),4);
   const direct=await browser.newPage({viewport:{width,height:850},hasTouch:touch,isMobile:touch});
   await direct.route('https://**/*',r=>r.abort());
   await direct.goto(page.url());
   await direct.evaluate(loadFixture,rows);
   assert.deepEqual(await direct.locator('#komiCatalogGrid > article').evaluateAll(cards=>cards.map(c=>c.dataset.komiAnimeId)),['4001']);
   await direct.reload();
   await direct.evaluate(loadFixture,rows);
   assert.equal(await direct.locator('#komiCatalogGrid > article').count(),1);
   assert.equal(await direct.locator('.komi-search-item-status').count(),0);
   await direct.close();
   await page.locator('[data-komi-clear-filter="status"]').click();
   assert.equal(new URL(page.url()).searchParams.has('status'),false);
   assert.equal(new URL(page.url()).searchParams.get('age'),'pg13');

   await page.evaluate(()=>{
     const grid=document.getElementById('komiCatalogGrid');
     grid.insertAdjacentHTML('beforeend',renderKomiCatalogCard(animeList[0]));
   });
   const copies=page.locator('#komiCatalogGrid [data-komi-anime-id="4001"]');
   await showActions(copies.first());
   await copies.first().locator('[data-komi-quick-open]').click();
   await copies.first().getByRole('button',{name:'В планах',exact:true}).click();
   await page.waitForFunction(()=>document.querySelectorAll('#komiCatalogGrid [data-komi-status-kind="planned"]').length===2);
   assert.deepEqual(await page.evaluate(()=>window.catalogStatusWrite),
     {user_id:'catalog-fixture',anime_id:4001,status:'В планах'});
   assert.equal(await page.evaluate(()=>userAnimeStatuses[currentUser.username]['4001']),undefined);

   await page.keyboard.press(width===1440?'Meta+k':'Control+k');
   const dialog=page.locator('#komiSearchPanel:modal');
   await dialog.waitFor();
   const search=dialog.locator('#searchInput');
   assert.equal(await search.evaluate(el=>document.activeElement===el),true);
   if(touch) assert.equal(await page.locator('#komiMasthead .komi-bottom-nav').evaluate(el=>getComputedStyle(el).visibility),'hidden');
   for (const query of ['Фильм для проверки','A Film for Verification','検証映画']) {
     await search.fill(query);
     const result=dialog.locator('[data-komi-search-anime-id="4001"]');
     await result.waitFor();
     assert.equal(await result.locator('.komi-search-card-meta').textContent(),'2026 · Фильм');
     assert.equal(await result.locator('.komi-search-item-status').textContent(),'В планах');
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   }
   await page.keyboard.press('Escape');
   await dialog.waitFor({state:'hidden'});
   await page.evaluate(()=>{
     window.sameCatalogDocument=true;
     profilePageSection='anime';
     profileActiveTab='В планах';
     openProfile(currentUser.username);
   });
   await page.waitForURL(base+'/profile');
   const paused=page.locator('.profile-stat-card').filter({hasText:'В планах'});
   await paused.waitFor();
   assert.equal(await paused.locator('.stat-num').textContent(),'1','The profile must show the optimistic status before the write returns');
   assert.equal(await page.evaluate(()=>userAnimeStatuses[currentUser.username]['4001']),undefined);
   await page.evaluate(()=>window.finishCatalogStatus());
   await page.waitForFunction(()=>userAnimeStatuses[currentUser.username]['4001']==='В планах');
   assert.equal(await paused.locator('.stat-num').textContent(),'1');
   if(width===375||width===1440){
     await page.evaluate(()=>navigate('mine'));
     await page.locator('[data-library-tab="В планах"]').click();
     const saved=page.locator('#komiLibraryLists [data-library-search]');
     assert.equal(await saved.count(),1);
     await page.locator('#komiLibrarySearch').fill('nothing found');
     assert.equal(await saved.isHidden(),true);
     await page.locator('#komiLibrarySearch').fill('Фильм');
     assert.equal(await saved.isVisible(),true);
     const inc=saved.locator('[data-library-step="1"]');
     await inc.click();
     assert.equal(await saved.locator('progress').getAttribute('value'),'1');
     assert.match(await saved.locator('output').textContent(),/Серия 1 из 1/);
     assert.equal(await saved.locator('.komi-library-cover-progress').evaluate(e=>getComputedStyle(e).height),'2px');
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   }
   await page.evaluate(()=>navigate('catalog'));
   assert.equal(await page.evaluate(()=>window.sameCatalogDocument),true,'Catalog and profile kept the same document');
   await page.keyboard.press('Control+k');
   await search.press('ArrowDown');
   assert.equal(await page.evaluate(()=>document.activeElement.dataset.komiSearchAnimeId),'4001');
   await page.keyboard.press('ArrowUp');
   assert.equal(await dialog.locator('button.search-dropdown-item').last().evaluate(el=>document.activeElement===el),true);
   await page.keyboard.press('ArrowDown');
   if(process.env.KOMI_CAPTURE) await page.screenshot({path:process.env.KOMI_CAPTURE+'-search-'+width+'.png'});
   await page.keyboard.press('Enter');
   await page.waitForURL(base+'/anime/4001');
   if(touch) {
     await page.goto(base+'/catalog',{waitUntil:'domcontentloaded'});
     await first.locator('a.komi-discovery-card').tap({position:{x:12,y:56}});
     await page.waitForURL(base+'/anime/4001');
   }
   assert.deepEqual(errors,[]);
   await page.close();
   console.log('PASS SSR, guest isolation, filter URLs, status sync, Ctrl+K and overflow at '+width+'px');
  }
  const guest=await browser.newPage({viewport:{width:390,height:850},hasTouch:true,isMobile:true});
  await guest.addInitScript(()=>{
    window.catalogGuestReady=new Promise(resolve=>{
      window.resolveCatalogGuest=()=>resolve({data:{session:null}});
    });
  });
  await guest.route('https://**/*',r=>r.request().url().includes('cdn.jsdelivr.net/npm/@supabase/supabase-js@')
    ? r.fulfill({contentType:'application/javascript',body:sdk}) : r.abort());
  await guest.goto(base+'/catalog',{waitUntil:'load'});
  await guest.evaluate(()=>{
    window.catalogBeforeAuth={
      toolbar:document.getElementById('catalog'),
      search:document.getElementById('komiCatalogSearchInput'),
      grid:document.getElementById('komiCatalogGrid')
    };
    if(!window.catalogBeforeAuth.search || komiSessionResolved) throw new Error('Guest catalog not interactive before auth resolves');
    window.resolveCatalogGuest();
  });
  await guest.waitForFunction(()=>komiSessionResolved);
  assert.equal(await guest.evaluate(()=>{
    const {toolbar,search,grid}=window.catalogBeforeAuth;
    return toolbar===document.getElementById('catalog') &&
      search===document.getElementById('komiCatalogSearchInput') &&
      grid===document.getElementById('komiCatalogGrid');
  }),true,'Initial guest auth should not replace unchanged catalog controls or cards');
  assert.equal(await guest.evaluate(()=>{
    currentUser={authUserId:'catalog-fixture',username:'catalog-fixture'};
    render();
    return Boolean(document.getElementById('komiHideWatched'));
  }),true,'Signed-in catalog controls still render');
  await guest.evaluate(()=>queueKomiSessionRestore());
  assert.equal(await guest.locator('#komiHideWatched').count(),0,'Actual sign-out still clears private catalog controls');
  await guest.close();
  console.log('PASS guest auth keeps the catalog DOM stable; a real sign-out rerenders account controls');
  const routePage=await browser.newPage({viewport:{width:1440,height:900}});
  await routePage.route('https://**/*',r=>r.request().url().includes('cdn.jsdelivr.net/npm/@supabase/supabase-js@')
    ? r.fulfill({contentType:'application/javascript',body:sdk}) : r.abort());
  await routePage.goto(base+'/catalog',{waitUntil:'domcontentloaded'});
  if(await routePage.locator('script[data-komi-catalog-module]').count()){
    assert.equal(await routePage.evaluate(()=>Boolean(window.KomiShopV3||window.KomiCollection)),false);
    await routePage.evaluate(()=>navigate('shop'));
    await routePage.locator('#shop .sv3-item').first().waitFor({timeout:10000});
    assert.equal(new URL(routePage.url()).pathname,'/shop');
    assert.equal(await routePage.evaluate(()=>typeof KomiCollection.render),'function');
    assert.equal(await routePage.locator('script[data-komi-catalog-module]').count(),0);
    console.log('PASS built catalog loads deferred modules before opening the shop in the same document');
  }
  await routePage.close();
 }finally{global.fetch=realFetch;await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1});
