'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),origin='https://nav-finish.test';
test('mobile dock has five direct routes, visible focus and clear pagination; desktop keeps its masthead', {timeout:60000},async()=>{
 const b=await chromium.launch({executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
 try{
  for(const width of [320,375,390,768,1440]){
   const p=await b.newPage({viewport:{width,height:880},hasTouch:width<768,reducedMotion:'reduce'});
   p.setDefaultTimeout(8000);
   await p.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
    const rel=['/','/catalog','/profile','/shop'].includes(url.pathname)?'index.html':url.pathname.slice(1);
    const file=path.resolve(root,rel);
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});
    return route.fulfill({path:file});
   });
   await p.goto(origin,{waitUntil:'load'});
   const nav=p.getByRole('navigation',{name:'Основная навигация',exact:true});
   assert.equal(await nav.count(),1);
   const controls=nav.locator(':scope > :is(a,button)');
   assert.deepEqual(await controls.evaluateAll(nodes=>nodes.map(el=>el.getAttribute('aria-label'))),
    width<768?['Главная','Каталог','Списки','Коллекции','Профиль']:['Главная','Каталог','Мои списки','Коллекции','Watch Party']);
   assert.equal(await p.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(9, 9, 13)');
   assert.deepEqual(await p.locator('#komiMasthead').evaluate(el=>{
    const css=getComputedStyle(el,'::before');return [css.backgroundColor,css.borderBottomColor,css.backdropFilter];
   }),['rgba(11, 11, 16, 0.9)','rgba(255, 255, 255, 0.08)','blur(12px)']);
   // Only one primary navigation is exposed at a time. Secondary routes
   // are in the account dialog rather than a second primary drawer.
   assert.equal(await p.locator('#komiLayoutMenu').isVisible(),false);
   assert.equal(await p.locator('#komiLayoutNavigation').isVisible(),false);
   const menuTrigger=p.locator('#komiJourneyAccount');
   const menu=p.locator('#komiQuickAccess');
   await menuTrigger.click();
   await menu.waitFor();
   for(const name of ['Коллекции и паки','Komi Premium','Партнёры','Случайное аниме'])
    assert.equal(await menu.getByText(name,{exact:true}).isVisible(),true);
   await p.keyboard.press('Escape');
   await menu.waitFor({state:'hidden'});
   assert.equal(await menuTrigger.evaluate(el=>document.activeElement===el),true);

   const search=p.getByRole('dialog',{name:'Быстрый поиск'});
   for(const key of ['Control+k','Meta+k']){
    await p.keyboard.press(key);
    await search.waitFor();
    assert.equal(await p.evaluate(()=>document.activeElement.id),'searchInput');
    assert.equal(await search.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(17, 17, 22)');
    await p.keyboard.press('Escape');
    await search.waitFor({state:'hidden'});
   }
   if(width>=768) assert.equal(await p.locator('#komiSearchTrigger kbd').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(30, 30, 38)');
   if(width<768){
    const home=nav.getByRole('link',{name:'Главная'});
    assert.deepEqual(await home.evaluate(el=>[getComputedStyle(el,'::before').height,
      getComputedStyle(el.querySelector('svg')).color]),['2px','rgb(255, 255, 255)']);
    assert.ok((await nav.boundingBox()).y>800);
    await nav.getByRole('button',{name:'Профиль',exact:true}).tap();
    await p.locator('#authModal.active').waitFor();
    assert.equal(await nav.isVisible(),false);
    await p.evaluate(()=>closeAuthModal());
    await p.locator('#komiJourneyAccount').tap();
    const account=p.locator('#komiQuickAccess[open]');
    assert.equal(await account.getByRole('link',{name:'Магазин AniCoin',exact:true}).isVisible(),true);
    assert.equal(await account.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(17, 17, 22)');
    await account.locator('.stream-settings summary').click();
    const sound=account.locator('#komiSoundToggle');
    assert.equal(await sound.getAttribute('aria-pressed'),'false');
    for(const value of ['on','off']){
     await sound.click();
     assert.equal(await p.evaluate(()=>localStorage.getItem('komi.ui.sound.enabled')),value);
     assert.equal(await sound.getAttribute('aria-pressed'),String(value==='on'));
    }
    await p.keyboard.press('Escape');
    await account.waitFor({state:'hidden'});
   }
   await p.evaluate(()=>{
    animeList=Array.from({length:32},(_,i)=>({id:String(990050+i),title:'Тестовый тайтл '+i,
      shikiRating:9,year:'2026',type:'tv',syncStatus:'synced',episodeCount:4}));
    komiHomeCatalogReady=catalogInitialLoadComplete=komiCatalogDubsLive=komiCatalogSearchReady=true;
    catalogInitialLoadFailed=false;
    ++komiCatalogRevision;
    currentUser={username:'nav-fixture',authUserId:'nav-fixture'};
   });
   await nav.getByRole('link',{name:'Главная'}).focus();
   await p.keyboard.press('ArrowRight');
   assert.equal(await p.evaluate(()=>document.activeElement.dataset.komiRoute),'catalog');
   assert.equal(await nav.locator('[aria-current]').getAttribute('data-komi-route'),'home');
   await p.keyboard.press('Space');
   assert.ok(await nav.evaluate(bar=>{
     const item=bar.querySelector('[aria-current]');
     const highlight=getComputedStyle(bar,'::after');
     return highlight.transitionDuration==='0s' && highlight.content!=='none' &&
       Math.abs(new DOMMatrix(highlight.transform).m41-item.offsetLeft)<1 &&
       Math.abs(parseFloat(highlight.width)-item.offsetWidth)<1;
   }),'Reduced motion must position the highlight immediately');
   assert.equal(await nav.getByRole('link',{name:'Каталог',exact:true}).getAttribute('aria-current'),'page');
   await p.evaluate(async()=>{
    komiSessionResolved=true;
    _supabase={rpc:async()=>({data:{balance:10355}})};
    await aniCoinRequest('read');
    window.scrollTo(0,document.documentElement.scrollHeight);
   });
   const wallet=p.locator('#komiHeaderAniCoin');
   assert.equal(await wallet.isVisible(),true);
   const walletRect=await wallet.boundingBox();
   assert.ok(walletRect.x>=0&&walletRect.x+walletRect.width<=width);
   assert.equal(await wallet.locator('#komiHeaderAniCoinValue').textContent(),new Intl.NumberFormat('ru-RU').format(10355));
   assert.deepEqual(await wallet.evaluate(el=>{
    const css=getComputedStyle(el);return [css.backgroundColor,css.borderTopColor,css.color];
   }),['rgba(255, 255, 255, 0.06)','rgba(255, 255, 255, 0.12)','rgb(228, 228, 231)']);
   if(width<768){
    const pagination=p.locator('#komiCatalogMore button').first();
    await pagination.waitFor();
    const box=await pagination.boundingBox(),bar=await nav.boundingBox();
    assert(box.y+box.height<bar.y,JSON.stringify({width,box,bar}));
    await nav.getByRole('link',{name:'Списки',exact:true}).tap();
    await p.waitForURL(origin+'/#mine');
    await nav.getByRole('button',{name:'Профиль',exact:true}).tap();
    await p.waitForURL(origin+'/profile');
    assert.equal(await nav.getByRole('button',{name:'Профиль'}).getAttribute('aria-current'),'page');
   }
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   console.log('PASS 5-tab nav, coin counter, account routes and no overlap at '+width+'px');
   await p.close();
  }
 }finally{await b.close();}
});
