'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),path=require('node:path'),fs=require('node:fs/promises');
const {createServer}=require('node:http');
let chromium;try{({chromium}=require('playwright'));}catch{}
const catalog=require('../api/catalog');
const root=path.join(__dirname,'..');
const fixture=[
 {id:'91001',title:'Русский пример',year:'2024',genres:['Драма'],episodeCount:3,syncStatus:'synced',komiVerifiedDubMask:1},
 {id:'91002',title:'Украинский пример',year:'2025',genres:['Комедия'],episodeCount:3,syncStatus:'synced',komiVerifiedDubMask:2},
 {id:'91003',title:'Двуязычный пример',year:'2024',genres:['Драма'],episodeCount:3,syncStatus:'synced',komiVerifiedDubMask:3},
 {id:'91004',title:'Только метаданные',year:'2024',genres:['Драма'],episodeCount:3,syncStatus:'synced',komiVerifiedDubMask:0,audioLanguage:'UKR',language:'ru',dubs:['ru','uk']},
 {id:'91005',title:'Субтитры',year:'2024',genres:['Драма'],episodeCount:3,syncStatus:'synced',komiVerifiedDubMask:0,episodes:[{number:1,sources:{'UKR SUB · Studio':'https://moonanime.art/embed/1'}}]}
];
async function load(page,rows,live=true) {
 await page.evaluate(({rows,live})=>{
  animeList=rows;currentView='catalog';catalogInitialLoadComplete=true;catalogInitialLoadFailed=false;
  komiHomeCatalogReady=komiCatalogSearchReady=true;komiCatalogDubsLive=live;++komiCatalogRevision;
  render();
 },{rows,live});
}
const ids=page=>page.locator('#komiCatalogGrid > article').evaluateAll(cards=>cards.map(c=>c.dataset.komiAnimeId).sort());
test('verified dub filter composes on desktop/mobile, never shows provisional cards, and survives history', {skip:!chromium,timeout:40000},async()=>{
 const realFetch=global.fetch;let calls=0;
 global.fetch=async()=>{++calls;return {ok:true,json:async()=>fixture.map(data=>({shikimori_id:data.id,data}))};};
 const server=createServer(async(req,res)=>{
  const u=new URL(req.url,'http://localhost');
  if(u.pathname==='/catalog'){req.query=Object.fromEntries(u.searchParams);return catalog(req,res);}
  const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(!file.startsWith(root+path.sep))return res.writeHead(404).end();
  const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'}[path.extname(file)];
  try{res.setHeader('Content-Type',mime||'application/octet-stream');res.end(await fs.readFile(file));}
  catch{return res.writeHead(404).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROME||process.env.KOMI_CHROMIUM||undefined});
  const noJs=await browser.newPage({javaScriptEnabled:false});
  await noJs.route('https://**/*',r=>r.abort());
  const boot=await noJs.goto(base+'/catalog?audio=uk');
  assert.equal(boot.status(),200);
  assert.equal(boot.headers()['x-robots-tag'],'noindex, follow');
  assert.equal(calls,0,'No SSR upstream and no image fanout for audio-filtered routes');
  assert.equal(await noJs.locator('.komi-catalog-card').count(),0);
  assert.match(await noJs.locator('[data-komi-ssr-catalog]').innerText(),/Проверяем озвучку/);
  assert.equal(await noJs.getByRole('link',{name:'Открыть каталог без фильтра'}).getAttribute('href'),'/catalog');
  await noJs.close();

  for(const width of [1440,390]){
   const mobile=width<768;
   const page=await browser.newPage({viewport:{width,height:920},hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'});
   page.setDefaultTimeout(5000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('https://**/*',r=>r.abort());
   await page.goto(base+'/catalog?audio=uk');
   // Simulate an IndexedDB full snapshot: never call a resumed old list "verified".
   await load(page,fixture,false);
   assert.deepEqual(await ids(page),[]);
   assert.match(await page.locator('#komiCatalogCount').textContent(),/Проверяем озвучку/);
   // Partial index must not turn one confirmed row into an allegedly complete count.
   await load(page,fixture.map((x,i)=>i===1?{...x,komiVerifiedDubMask:null}:x));
   assert.deepEqual(await ids(page),[]);
   assert.match(await page.locator('.komi-catalog-empty').textContent(),/ещё не все тайтлы/);
   await load(page,fixture);
   assert.deepEqual(await ids(page),['91002','91003']);
   assert.equal(await page.locator('#komiCatalogAudio').inputValue(),'uk');
   if(mobile){
    await page.locator('.komi-mobile-filter-trigger').click();
    const sheet=page.locator('#komiMobileSheet');
    assert.equal(await sheet.getByLabel('Язык озвучки').inputValue(),'uk');
    await sheet.getByLabel('Язык озвучки').selectOption('ru');
    await sheet.getByLabel('Жанр',{exact:true}).selectOption('Драма');
    await sheet.getByRole('button',{name:'Применить'}).click();
   }else{
    await page.locator('[data-komi-more-filters]').click();
    const audio=page.locator('#komiCatalogAudio');
    assert.equal(await audio.inputValue(),'uk');
    await audio.selectOption('ru');
    await page.locator('#komiCatalogGenre').selectOption('Драма');
   }
   assert.equal(new URL(page.url()).searchParams.get('audio'),'ru');
   assert.equal(new URL(page.url()).searchParams.get('genre'),'Драма');
   assert.deepEqual(await ids(page),['91001','91003']);
   await page.goBack();
   // A desktop select commits its own history entry. The mobile sheet commits
   // the entire draft together. Verify both intermediate and original states.
   if(!mobile){
    await page.waitForFunction(()=>new URLSearchParams(location.search).get('audio')==='ru'&&!new URLSearchParams(location.search).has('genre')&&document.getElementById('komiCatalogGenre')?.value==='Все');
    assert.deepEqual(await ids(page),['91001','91003']);
    await page.goBack();
   }
   await page.waitForFunction(()=>new URLSearchParams(location.search).get('audio')==='uk'&&!new URLSearchParams(location.search).has('genre')&&document.getElementById('komiCatalogAudio')?.value==='uk');
   assert.deepEqual(await ids(page),['91002','91003']);
   await page.locator('#komiCatalogSearchInput').fill('Только метаданные');
   assert.match(await page.locator('.komi-catalog-empty').textContent(),/Нет совпадений с подтверждённой озвучкой/);
   await page.getByRole('button',{name:'Убрать фильтр озвучки'}).click();
   assert.equal(new URL(page.url()).searchParams.has('audio'),false);
   assert.deepEqual(await ids(page),['91004']);
   await load(page,fixture.map(x=>({...x,komiVerifiedDubMask:x.komiVerifiedDubMask&1})));
   assert.equal(await page.locator('#komiCatalogAudio option[value=uk]').evaluate(el=>el.disabled),true);
   assert.match(await page.locator('#komiCatalogAudio option[value=uk]').textContent(),/не подтверждена/);
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{global.fetch=realFetch;await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
