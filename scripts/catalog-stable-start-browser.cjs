/* Public route with controlled SDK calls and a real cold/warm IndexedDB scan. */
'use strict';
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdir,readFile,writeFile}=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
const catalog=require('../api/catalog');
const root=path.resolve(__dirname,'..');
const rows=Array.from({length:55},(_,i)=>({
  shikimori_id:4701+i,updated_at:'2026-11-30T00:00:00Z',
  data:{title:i===48?'Премьера теста':'Карточка '+i,year:i>=48?2027:2023,
    shikiRating:i===48?8.7:i>=48?7.4:9.8,poster:'https://shikimori.io/uploads/poster/animes/'+(4701+i)+'/test.jpeg'}
}));
delete rows[50].data.year;
rows[50].data.releaseYear='Зима 2027';
const sdk=`
  window.catalogTestRequests = [];
  let releaseCatalog;
  const fullCatalogGate = new Promise(resolve => { releaseCatalog = resolve; });
  window.releaseCatalog = releaseCatalog;
  const rows = ${JSON.stringify(rows)};
  window.supabase = { createClient() { return {
    auth: { getSession: () => Promise.resolve({data:{session:null}}),
      onAuthStateChange: () => ({data:{subscription:{unsubscribe(){}}}}) },
    from(table) {
      let start = 0, limit = 48;
      const q = {
        select(){ return q; },
        gt(key,value){ start = value; return q; },
        order(){ return q; },
        limit(n){ limit=n; return q; },
        async abortSignal(){
          window.catalogTestRequests.push({table,start,limit});
          if (table!=='komi_catalog_cards') return {data:[]};
          if (start) await fullCatalogGate;
          return {data: rows.filter(row=>row.shikimori_id>start).slice(0,limit)};
        },
        then(resolve){ resolve({data:[]}); },
      };
      return q;
    }
  };} };
`;
const server=createServer(async (req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/legacy-cache-fixture')return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Cache fixture</title>');
  if(url.pathname==='/catalog') {
    req.query=Object.fromEntries(url.searchParams);
    return catalog(req,res);
  }
  const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
  if(!file.startsWith(root+path.sep))return res.writeHead(404).end();
  const mime={'.html':'text/html','.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml'}[path.extname(file)];
  try {res.setHeader('Content-Type',mime||'application/octet-stream');res.end(await readFile(file));}
  catch {res.writeHead(404).end();}
});
const domIds=page=>page.locator('#komiCatalogGrid > article').evaluateAll(cards=>cards.map(c=>c.dataset.komiAnimeId));
const waitForPartial=page=>page.waitForFunction(()=>window.catalogTestRequests?.some(r=>r.table==='komi_catalog_cards' && r.start===4748));
const waitForComplete=page=>page.waitForFunction(()=>komiCatalogDubsLive && komiHomeCatalogReady &&
  !!document.querySelector('#komiCatalogGrid > article'));
const pixel=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
(async()=>{
 const realFetch=global.fetch;
 global.fetch=async url=>{
   assert.equal(new URL(url).pathname,'/rest/v1/komi_catalog_cards');
   return {ok:true,json:async()=>rows.slice(0,48)};
 };
 const originalFlag=process.env.KOMI_CATALOG_ORDERED_FIRST_SCREEN;
 process.env.KOMI_CATALOG_ORDERED_FIRST_SCREEN='0';
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROME||process.env.KOMI_CHROMIUM||undefined});
  const noJs=await browser.newPage({javaScriptEnabled:false});
  await noJs.route('https://**/*',r=>r.abort());
  await noJs.goto(base+'/catalog');
  assert.equal(await noJs.locator('.komi-catalog-card').count(),48);
  assert.equal(await noJs.locator('#komiCatalogBootGrid').isVisible(),false);
  assert.equal(await noJs.getByRole('link',{name:/^Карточка 0\b/}).getAttribute('href'),'/anime/4701');
  await noJs.close();
  for(const width of [390,1440]){
    const page=await browser.newPage({viewport:{width,height:900}});
    const errors=[],posterRequests=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',r=>{
      const url=new URL(r.request().url());
      if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('supabase-js'))
        return r.fulfill({status:200,contentType:'application/javascript',body:sdk});
      if(url.hostname==='wsrv.nl'&&(url.searchParams.get('url')||'').includes('/animes/47')){
        posterRequests.push(url.searchParams.get('url'));
        return r.fulfill({status:200,contentType:'image/gif',body:pixel});
      }
      return r.abort();
    });
    await page.goto(base+'/catalog',{waitUntil:'domcontentloaded'});
    await waitForPartial(page);
    assert.equal(await page.locator('.komi-catalog-card').count(),0,'SSR and first low-ID page must not surface as results');
    assert.equal(await page.locator('#komiCatalogGrid').getAttribute('aria-busy'),'true');
    assert.equal(posterRequests.length,0,'No requests for temporary covers on cold load');
    await page.evaluate(()=>window.releaseCatalog());
    await waitForComplete(page);
    const expected=await domIds(page);
    assert.deepEqual(expected.slice(0,3),['4749','4750','4751']);
    const first=page.locator('#komiCatalogGrid article').first();
    assert.equal(await first.locator('small').textContent(),'2027 · Сериал · Анонс');
    assert.equal(await first.locator('.stream-episodes').textContent(),'Анонс');
    assert.equal(await first.locator('img').getAttribute('fetchpriority'),'high');
    await page.waitForFunction(async()=>Boolean((await KomiPublicCatalogCache.read())?.length));

    // The hosted browser occasionally times out here without leaving a DOM
    // snapshot. Keep the same expectation/timeout; save only a failed warm load.
    const traceWarmReload=process.env.CI === 'true' || process.env.KOMI_CATALOG_TRACE === '1';
    const warmBefore=traceWarmReload ? await page.evaluate(async()=>{
      const cache=await KomiPublicCatalogCache.read();
      return {count:cache?.length??null, expectedYear:cache?.find(item=>item.id==='4749')?.year??null};
    }) : null;
    const trace=page.context().tracing;
    if(traceWarmReload) await trace.start({screenshots:true,snapshots:true,sources:true});
    let warmFailurePath;
    try {
      await page.reload({waitUntil:'domcontentloaded'});
      await waitForPartial(page);
      await page.waitForFunction(()=>document.querySelector('#komiCatalogGrid article')?.dataset.komiAnimeId==='4749');
    } catch (error) {
      if(traceWarmReload){
        const dir=path.resolve(root,'browser-test-results');
        const prefix=path.join(dir,'catalog-warm-reload-'+width);
        try {
          await mkdir(dir,{recursive:true});
          warmFailurePath=prefix+'-trace.zip';
          const after=await page.evaluate(async()=>{
            const view={
              firstIds:[...document.querySelectorAll('#komiCatalogGrid > article')].slice(0,5).map(card=>card.dataset.komiAnimeId),
              busy:document.getElementById('komiCatalogGrid')?.getAttribute('aria-busy')??null,
              catalogCount:typeof animeList==='undefined'?null:animeList.length,
              fullCatalog:typeof komiHomeCatalogReady==='undefined'?null:komiHomeCatalogReady,
              failed:typeof catalogInitialLoadFailed==='undefined'?null:catalogInitialLoadFailed,
              sessionReady:typeof komiSessionResolved==='undefined'?null:komiSessionResolved,
              elapsedMs:Math.round(performance.now())
            };
            const result=await Promise.race([
              Promise.resolve(window.KomiPublicCatalogCache?.read()).then(cache=>({
                count:cache?.length??null,expectedYear:cache?.find(item=>item.id==='4749')?.year??null
              })),
              new Promise(resolve=>setTimeout(()=>resolve({readTimedOut:true}),1500))
            ]);
            return {...view,cache:result};
          }).catch(error=>({diagnosticError:error.message}));
          const states={width,expectedFirstId:'4749',before:warmBefore,after,applicationErrors:errors};
          console.error('Catalog warm reload state: '+JSON.stringify(states));
          await writeFile(prefix+'-state.json',JSON.stringify(states,null,2)+'\n');
          await page.screenshot({path:prefix+'.png',timeout:5000}).catch(()=>{});
        } catch (diagnosticError) { console.warn('Catalog warm reload diagnostics:',diagnosticError.message); }
      }
      throw error;
    } finally {
      if(traceWarmReload) await trace.stop(warmFailurePath ? {path:warmFailurePath} : {}).catch(error=>
        console.warn('Catalog warm reload trace:',error.message));
    }
    assert.equal(await page.evaluate(()=>komiCatalogDubsLive),false,'Warm catalog is already visible with live data delayed');
    assert.deepEqual(await domIds(page),expected,'The public cache retains default ranking');
    assert.equal(await first.locator('small').textContent(),'2027 · Сериал · Анонс');
    assert.equal(await first.locator('.stream-episodes').textContent(),'Анонс');
    await page.evaluate(()=>window.releaseCatalog());
    await waitForComplete(page);
    assert.deepEqual(await domIds(page),expected,'Live hydration from identical rows must not swap the visible list');

    // Wait for the real cached scan. Write an independent old payload rather
    // than treating the current chunked record as an old single-record cache.
    assert.equal(await page.evaluate(()=>KomiPublicCatalogCache.write(animeList)),true);
    await page.goto(base+"/legacy-cache-fixture",{waitUntil:"domcontentloaded"});
    const legacy=rows.map(row=>({id:String(row.shikimori_id),title:row.data.title}));
    await page.evaluate(items=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('komi-public-catalog-v1',1);
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result,tx=db.transaction('catalog','readwrite'),store=tx.objectStore('catalog');
        store.put({version:2,savedAt:Date.now(),items},'latest');
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onabort=tx.onerror=()=>{db.close();reject(tx.error);};
      };
    }),legacy);
    await page.goto(base+'/catalog?year=2027&q='+encodeURIComponent('Премьера теста'),{waitUntil:'domcontentloaded'});
    await waitForPartial(page);
    assert.equal(await page.locator('.komi-catalog-card').count(),0);
    assert.equal(await page.evaluate(()=>KomiPublicCatalogCache.read()),null);
    assert.equal(await page.locator('#komiCatalogSearchInput').inputValue(),'Премьера теста');
    await page.evaluate(()=>window.releaseCatalog());
    await waitForComplete(page);
    assert.deepEqual(await domIds(page),['4749']);
    assert.equal(new URL(page.url()).searchParams.get('year'),'2027');
    assert.deepEqual(errors,[]);
    console.log('PASS '+width+'px: no partial flash, real warm snapshot agrees with live, v2 discarded, URL filters retained');
    await page.close();
  }
 }finally{
   if(originalFlag===undefined)delete process.env.KOMI_CATALOG_ORDERED_FIRST_SCREEN;
   else process.env.KOMI_CATALOG_ORDERED_FIRST_SCREEN=originalFlag;
   global.fetch=realFetch;await browser?.close();await new Promise(resolve=>server.close(resolve));
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
