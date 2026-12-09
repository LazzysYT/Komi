'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.KOMI_PLAYWRIGHT||'playwright');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const actual=read('index.html'), boot=read('komi-home-boot.js');
const critical=actual.match(/<style id="komi-watch-entry-visibility">\s*#komiWatchEntry\{[\s\S]+?<\/style>/)[0];
const cover=actual.match(/<div id="komiWatchEntry" aria-hidden="true">[\s\S]+?<\/div>/)[0];
const css=['cinema-layout-v3.css','cinema-watch-monochrome.css','komi-watch-compact-v6.css'].map(read).join('\n');
const watchHTML=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${critical}<script src="/boot.js"></script><style>${css}body{margin:0;color:#eee}</style><body>${cover}
<main id="mainContainer"><h1>Провожающая в последний путь Фрирен</h1></main>
<div id="watchModal"><div class="komi-watch-stage"><div class="komi-watch-quick-actions" style="grid-column:1/-1;margin:12px!important;width:auto">
<details class="komi-deck-more"><summary aria-label="Дополнительные действия">•••</summary><div class="komi-deck-menu">
<p class="komi-cinema-external-note">Внешний плеер: пауза, перемотка и переключение выполняются в самом плеере.</p>
<button class="komi-watch-expand" style="position:absolute;top:0;left:-160px">⛶ <span>На весь экран</span></button>
<button>Видео не работает?</button><div class="komi-adfree-option"><button>Только без рекламы</button><span class="komi-adfree-caption">Проверенного источника без рекламы пока нет</span></div><div class="komi-deck-actions"><button>Свет</button></div>
</div></details></div></div></div></body>`;
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  await page.route('https://komi.test/**',route=>new URL(route.request().url()).pathname==='/boot.js'?
    route.fulfill({contentType:'text/javascript',body:boot}):route.fulfill({contentType:'text/html',body:watchHTML}));
  await page.goto('https://komi.test/?anime=61469&season=1&episode=2',{waitUntil:'domcontentloaded'});
  assert.equal(await page.getByRole('status',{name:''}).isVisible(),true);
  assert.equal(await page.getByRole('heading',{name:/Фрирен/}).isVisible(),false);
  assert.equal(await page.getByRole('link',{name:'В каталог'}).isVisible(),true);
  await page.evaluate(()=>{document.querySelector('#watchModal').classList.add('active');document.documentElement.classList.remove('komi-watch-entry');});
  for(const width of [1280,390,320]){
   await page.setViewportSize({width,height:720});
   const trigger=page.getByLabel('Дополнительные действия');
   await trigger.click();
   const result=await page.evaluate(()=>{
    const menu=document.querySelector('.komi-deck-menu');
    const box=menu.getBoundingClientRect(), controls=[...menu.querySelectorAll('button,.komi-cinema-external-note,.komi-adfree-caption')].map(n=>n.getBoundingClientRect());
    return {left:box.left,right:box.right,viewport:innerWidth,scroll:menu.scrollWidth,client:menu.clientWidth,
      separate:controls.every((r,i)=>i===0||r.top>=controls[i-1].bottom-1)};
   });
   assert.ok(result.left>=0&&result.right<=result.viewport&&result.scroll<=result.client+1&&result.separate,JSON.stringify({width,...result}));
   await trigger.click();
  }
  await page.goto('https://komi.test/?anime=invalid');
  assert.equal(await page.getByRole('heading',{name:/Фрирен/}).isVisible(),true);
  console.log('PASS cold watch route shows no homepage and player overflow fits 1280, 390 and 320px');

  const inline = await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  inline.on('pageerror',error=>console.log('Direct watch page error:',error.message));
  await inline.addInitScript(()=>{
   const focus=HTMLElement.prototype.focus;
   HTMLElement.prototype.focus=function(...args){
    if(this.matches('#watchModal .komi-player-heading h1')) {
     window.watchSourceBeforeFocus=document.querySelector('#watchModal .player-wrapper :is(iframe,video)')?.getAttribute('src');
    }
    return focus.apply(this,args);
   };
  });
  const title = {
   title:'Прямая ссылка — тест',year:2025,poster:'/anime-artwork.svg',
   episodes:[
    {number:1,season:1,sources:{Direct:'https://media.komi.test/test.mp4'}},
    {number:2,season:1,sources:{External:'https://media.komi.test/episode/2'}}
   ]
  };
  const previousFetch = global.fetch;
  const pages={};
  try {
   global.fetch = async () => ({ok:true,json:async()=>[{shikimori_id:61469,updated_at:'2026-12-07T00:00:00Z',data:title}]});
   for(const autoplay of ['1','0']) {
    await require('../api/anime')({method:'GET',query:{id:'61469',season:'1',episode:'2',autoplay}},{
     setHeader(){},end(html){pages[autoplay]=html;}
    });
   }
  } finally {global.fetch=previousFetch;}
  assert.match(pages['1'],/<meta name="komi-watch-entry-id" content="61469">/);
  assert.doesNotMatch(pages['1'],/<script[^>]+src="\.\//);
  const preconnects = (pages['1'].match(/<link rel="preconnect" href="[^"]+"[^>]*>/g) || [])
   .map(link=>link.match(/href="([^"]+)"/)[1]);
  assert.deepEqual(preconnects,[
   'https://s4.anilist.co','https://cdn.jsdelivr.net','https://xebglnnpoutmdcgukbxf.supabase.co'
  ],'Do not open speculative font and poster-proxy connections on the direct player route');
  assert.match(pages['1'],/<link id="komi-font-css" [^>]*href="https:\/\/fonts\.googleapis\.com/);
  assert.doesNotMatch(pages['1'],/komi\.first-paint\.css/,'Do not load the overlapping homepage stylesheet');
  const bases = pages['1'].match(/<link rel="stylesheet" media="print" data-komi-watch-css href="\/komi\.production\.css[^>]*>/g) || [];
  assert.equal(bases.length,1,'Player receives the application base stylesheet once');
  assert.doesNotMatch(pages['0'],/komi-watch-entry-id/);
  const documents=[];
  let baseRequests=0;
  const commerceModules=[];
  let releaseApp;
  const appGate=new Promise(resolve=>{releaseApp=resolve;});
  let releaseCss;
  const cssGate=new Promise(resolve=>{releaseCss=resolve;});
  await inline.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(route.request().isNavigationRequest() && route.request().frame()===inline.mainFrame()) documents.push(u.pathname+u.search);
   if(u.hostname==='media.komi.test'&&u.pathname==='/episode/2')return route.fulfill({contentType:'text/html',body:'<p>External fixture</p>'});
   if(u.origin!=='https://komi.test'||u.pathname.startsWith('/api/'))return route.abort();
   if(u.pathname==='/anime/61469')return route.fulfill({contentType:'text/html',body:pages[u.searchParams.get('autoplay')==='1'?'1':'0']});
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:actual});
   if(u.pathname==='/app-main.js')await appGate;
   if(u.pathname==='/komi.production.css'){baseRequests++;await cssGate;}
   if(['/komi-shop-v3.js','/komi-collection.js'].includes(u.pathname))commerceModules.push(u.pathname);
   const local=path.join(__dirname,'..',u.pathname);
   return fs.existsSync(local)&&fs.statSync(local).isFile()?route.fulfill({path:local}):route.abort();
  });
  await inline.goto('https://komi.test/anime/61469?episode=2&autoplay=1#player',{waitUntil:'commit'});
  const earlyHeading=inline.locator('#komiWatchEntryTitle');
  try {
   await earlyHeading.waitFor({state:'visible',timeout:5000});
   await inline.waitForFunction(()=>performance.getEntriesByName('first-contentful-paint').length>0);
   assert.equal(await earlyHeading.textContent(),title.title);
   assert.equal(await inline.locator('#mainAppLayoutContainer').evaluate(el=>getComputedStyle(el).display),'none',
     'Do not lay out the shared homepage chrome under a direct-player first paint');
   await earlyHeading.evaluate(node=>{
    node.dataset.watchEntryTest='same-heading';
    node.parentElement.dataset.watchEntryGroupTest='same-group';
    node.parentElement.querySelector('.komi-watch-title-back').dataset.watchEntryBackTest='same-back';
   });
   releaseApp();
   await inline.waitForFunction(()=>typeof openWatchModal==='function');
   assert.equal(await inline.locator('#watchModal.active .komi-player-heading h1').count(),0,
     'Do not mount an unstyled player while its base stylesheet is gated');
  } finally {releaseApp();releaseCss();}
  try { await inline.locator('#watchModal.active .komi-player-heading h1').waitFor({timeout:7000}); } catch (error) {
   console.log(await inline.evaluate(()=>({hasApp:typeof openWatchModal, opened:typeof komiSeoDeepLinkOpened==='boolean'&&komiSeoDeepLinkOpened, ids:typeof animeList==='object'&&animeList.map(a=>[a.id,a.episodes?.length]), path:location.pathname+location.search+location.hash, status:document.getElementById('komiWatchEntryStatus')?.textContent, player:document.getElementById('watchModalContent')?.innerText.slice(0,240), blocked:document.documentElement.className})));
   throw error;
  }
  assert.equal(await inline.locator('#watchModal .komi-player-heading h1').textContent(),title.title);
  assert.equal(await inline.locator('#watchModal .komi-player-heading h1').getAttribute('data-watch-entry-test'),'same-heading');
  assert.equal(await inline.locator('#watchModal .komi-player-heading > div').first().getAttribute('data-watch-entry-group-test'),'same-group');
  assert.equal(await inline.locator('#watchModal .komi-player-heading .komi-watch-title-back').getAttribute('data-watch-entry-back-test'),'same-back');
  assert.equal(await inline.locator('#watchModal .komi-player-heading .komi-watch-entry-meta').count(),0,
    'Use real episode metadata when the persistent heading is hydrated');
  const episodeLabel=inline.locator('#watchModal.active .komi-player-heading p').first();
  assert.match(await episodeLabel.textContent(),/Сезон 1 · Серия 2 из 2/);
  assert.equal(new URL(inline.url()).searchParams.get('autoplay'),'1','Initial player startup retains the direct-entry route');
  assert.deepEqual(documents,['/anime/61469?episode=2&autoplay=1']);
  assert.equal(baseRequests,1,'The application base stylesheet reuses the preload instead of downloading twice');
  assert.equal(await inline.locator('#komiWatchEntryData').count(),0);
  assert.equal(await inline.locator('#komiWatchEntry').isHidden(),true);
  assert.deepEqual(await inline.locator('link[data-komi-watch-css]').evaluateAll(links=>
   [...new Set(links.map(link=>link.media))]),['all'],'The full cascade is ready before revealing the player');
  await inline.waitForFunction(()=>document.activeElement?.matches('#watchModal .komi-player-heading h1'));
  assert.equal(await inline.evaluate(()=>window.watchSourceBeforeFocus),'https://media.komi.test/episode/2',
    'The external player is mounted before deferred cold-entry focus');
  assert.equal(await inline.locator('#mainContainer').locator('.komi-static-catalog,.komi-home-discovery').count(),0,
    'Player startup never renders a catalogue skeleton or home behind playback');

  await inline.locator('#komiPrevEpisode').click();
  await inline.waitForURL(url=>url.searchParams.get('episode')==='1' && url.hash==='#player');
  assert.match(await episodeLabel.textContent(),/Сезон 1 · Серия 1 из 2/);
  const playerUrl=new URL(inline.url());
  assert.equal(playerUrl.searchParams.get('autoplay'),'1','Episode switch keeps the direct-entry route reloadable');
  assert.equal(documents.length,1,'Episode switch does not replace the document');
  await inline.reload({waitUntil:'domcontentloaded'});
  await episodeLabel.waitFor({timeout:7000});
  assert.match(await episodeLabel.textContent(),/Сезон 1 · Серия 1 из 2/);
  await inline.waitForFunction(()=>document.activeElement?.matches('#watchModal .komi-player-heading h1'));
  assert.equal(await inline.evaluate(()=>window.watchSourceBeforeFocus),'https://media.komi.test/test.mp4',
    'Native playback attaches before deferred cold-entry focus');
  assert.equal(inline.url(),playerUrl.href);
  assert.deepEqual(documents,['/anime/61469?episode=2&autoplay=1',playerUrl.pathname+playerUrl.search]);
  assert.equal(await inline.locator('#komiWatchEntry').isHidden(),true);
  await inline.evaluate(()=>closeWatchModal());
  assert.equal(new URL(inline.url()).pathname,'/');
  assert.equal(await inline.locator('#watchModal').isHidden(),true);
  assert.notEqual(await inline.locator('#mainAppLayoutContainer').evaluate(el=>getComputedStyle(el).display),'none',
    'Closing the player restores the usual app layout');
  assert.deepEqual(commerceModules,[],'Watch startup, episode switching and close do not fetch storefront modules');
  await inline.evaluate(()=>navigate('shop'));
  await inline.waitForFunction(()=>typeof window.KomiShopV3?.render==='function' && typeof window.KomiCollection?.render==='function');
  assert.deepEqual(commerceModules.sort(),['/komi-collection.js','/komi-shop-v3.js']);
  await inline.locator('#shop:not(.komi-static-shop)').waitFor({state:'visible',timeout:7000});
  await inline.close();
  console.log('PASS direct watch entry switches episodes and reloads the selected episode in one document request');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
