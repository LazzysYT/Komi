'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.KOMI_PLAYWRIGHT||'playwright');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const actual=read('index.html'), boot=read('komi-home-boot.js');
const critical=actual.match(/<style id="komi-watch-entry-visibility">\s*#komiWatchEntry\{[\s\S]+?<\/style>/)[0];
const cover=actual.match(/<div id="komiWatchEntry">[\s\S]+?<\/div>/)[0];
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
  const title = {
   title:'Прямая ссылка — тест',year:2025,poster:'/anime-artwork.svg',
   episodes:[1,2].map(number=>({number,season:1,sources:{Direct:'https://media.komi.test/test.mp4'}}))
  };
  const previousFetch = global.fetch;
  let rendered;
  try {
   global.fetch = async () => ({ok:true,json:async()=>[{shikimori_id:61469,updated_at:'2026-12-07T00:00:00Z',data:title}]});
   await require('../api/anime')({method:'GET',query:{id:'61469',episode:'2',autoplay:'1'}},{
    setHeader(){},end(html){rendered=html;}
   });
  } finally {global.fetch=previousFetch;}
  assert.match(rendered,/<meta name="komi-watch-entry-id" content="61469">/);
  assert.doesNotMatch(rendered,/<script[^>]+src="\.\//);
  const documents=[];
  let releaseApp;
  const appGate=new Promise(resolve=>{releaseApp=resolve;});
  await inline.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(route.request().resourceType()==='document')documents.push(u.pathname);
   if(u.origin!=='https://komi.test'||u.pathname.startsWith('/api/'))return route.abort();
   if(u.pathname==='/anime/61469')return route.fulfill({contentType:'text/html',body:rendered});
   if(u.pathname==='/app-main.js')await appGate;
   const local=path.join(__dirname,'..',u.pathname);
   return fs.existsSync(local)&&fs.statSync(local).isFile()?route.fulfill({path:local}):route.abort();
  });
  await inline.goto('https://komi.test/anime/61469?episode=2&autoplay=1#player',{waitUntil:'commit'});
  const earlyHeading=inline.locator('#komiWatchEntryTitle');
  try {
   await earlyHeading.waitFor({state:'visible',timeout:5000});
   assert.equal(await earlyHeading.textContent(),title.title);
   await earlyHeading.evaluate(node=>{node.dataset.watchEntryTest='same-heading';});
  } finally {releaseApp();}
  try { await inline.locator('#watchModal.active .komi-player-heading h1').waitFor({timeout:7000}); } catch (error) {
   console.log(await inline.evaluate(()=>({hasApp:typeof openWatchModal, opened:typeof komiSeoDeepLinkOpened==='boolean'&&komiSeoDeepLinkOpened, ids:typeof animeList==='object'&&animeList.map(a=>[a.id,a.episodes?.length]), path:location.pathname+location.search+location.hash, status:document.getElementById('komiWatchEntryStatus')?.textContent, player:document.getElementById('watchModalContent')?.innerText.slice(0,240), blocked:document.documentElement.className})));
   throw error;
  }
  assert.equal(await inline.locator('#watchModal .komi-player-heading h1').textContent(),title.title);
  assert.equal(await inline.locator('#watchModal .komi-player-heading h1').getAttribute('data-watch-entry-test'),'same-heading');
  await inline.waitForFunction(()=>location.hash==='#player'&&!location.search.includes('autoplay'));
  assert.deepEqual(documents,['/anime/61469']);
  assert.equal(await inline.locator('#komiWatchEntryData').count(),0);
  assert.equal(await inline.locator('#komiWatchEntry').isHidden(),true);
  await inline.close();
  console.log('PASS direct watch navigation mounts the seeded public title without a second document request');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
