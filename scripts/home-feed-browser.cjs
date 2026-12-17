'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {gzipSync}=require('node:zlib');
const root=path.resolve(__dirname,'..');
const handler=require('../api/home-feed');
const iso=delta=>new Date(Date.now()+delta).toISOString();
const thisYear=new Date().getFullYear();
const feed=[];
for(const [shelf,count,first] of [['ranked',20,40000],['recent',8,41000],['calendar',4,42000]])
 for(let i=0;i<count;i++){
  const id=String(first+i);
  feed.push({shikimori_id:Number(id),shelf,data:{id,title:'Тайтл '+id,year:thisYear,type:'Сериал',episodeCount:8,
   syncStatus:'synced',shikiRating:8,poster:'https://example.com/'+id+'.jpg',
   ...(shelf==='recent'?{lastEpisodeAddedAt:iso(-120000-i*100000),lastEpisodeNumber:'6',lastEpisodeSeason:'2'}:{}),
   ...(shelf==='calendar'?{nextEpisodeAt:iso(86400000+i*100000),nextEpisodeNumber:'8'}:{})}});
 }
const controlledFetch=()=>Promise.resolve(new Response(JSON.stringify(feed)));

const type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp'};
test('endpoint uses bounded anonymous input, rejects oversized or incomplete data, respects rollout flag',async()=>{
 const run=async ({flag='1',year=String(thisYear),source=controlledFetch,method='GET'}={})=>{
  const prev=process.env.KOMI_HOME_FEED_ENABLED, old=global.fetch;
  try{
    process.env.KOMI_HOME_FEED_ENABLED=flag;
    global.fetch=source;
    const res={statusCode:200,headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=body;}};
    await handler({method,query:{year},headers:{authorization:'Bearer not forwarded',cookie:'private session'}},res);
    return res;
  }finally{
    if(prev===undefined)delete process.env.KOMI_HOME_FEED_ENABLED;else process.env.KOMI_HOME_FEED_ENABLED=prev;
    global.fetch=old;
  }
 };
 const good=await run({source:(url,request)=>{
  assert.equal(url.pathname,'/rest/v1/rpc/komi_public_home_feed_v1');
  assert.equal(url.searchParams.get('p_year'),String(thisYear));
  assert.deepEqual(Object.keys(request.headers).sort(),['Accept','apikey']);
  assert.match(request.headers.apikey,/^(?:sb_publishable_|eyJ)/);
  return controlledFetch();
 }});
 assert.equal(good.statusCode,200);
 assert.equal(JSON.parse(good.body).railIds.length,28);
 assert.equal((await run({flag:'0'})).statusCode,404);
 assert.equal((await run({method:'POST'})).statusCode,405);
 assert.equal((await run({year:'9999'})).statusCode,400);
 for(const source of [()=>new Response(JSON.stringify(feed.slice(0,5))),()=>new Response('a'.repeat(230001)),()=>new Response('',{status:500})]){
  const bad=await run({source});
  assert.equal(bad.statusCode,503);
  assert.equal(bad.headers['Cache-Control'],'no-store');
 }
});
test('guest uses bounded public rows only on home; catalog/search and fallback are still complete',{timeout:60000},async()=>{
 const oldFetch=global.fetch; global.fetch=controlledFetch;
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://local').pathname;
  if(pathname==='/api/home-feed'){req.query=Object.fromEntries(new URL(req.url,'http://local').searchParams);return handler(req,res);}
  const target=path.resolve(root,'.'+(pathname==='/'||pathname==='/catalog'?'/index.html':pathname));
  if(!target.startsWith(root+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile()){res.statusCode=404;res.end();return;}
  const file=fs.readFileSync(target),ct=type[path.extname(target)]||'application/octet-stream';
  res.setHeader('Content-Type',ct);
  if(/gzip/.test(req.headers['accept-encoding']||'')&&/html|javascript|css|svg/.test(ct)){
   res.setHeader('Content-Encoding','gzip');return res.end(gzipSync(file));
  }
  res.end(file);
 });
 await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.KOMI_CHROMIUM||undefined});
 try {
  assert.match(fs.readFileSync(path.join(root,'index.html'),'utf8'),/name="komi-bounded-home-feed"/,'build this test with KOMI_HOME_FEED_ENABLED=1');
  for(const mode of ['browse','search','fallback','desktop','slow','hung','early-intent','recover']){
   const cx=await browser.newContext({viewport:{width:mode==='desktop'?1440:390,height:844},isMobile:mode!=='desktop',hasTouch:mode!=='desktop',reducedMotion:'reduce'});
   const page=await cx.newPage();
   if(mode==='slow')await page.addInitScript(()=>{
    const observer=new MutationObserver(()=>{
     const image=document.querySelector('[data-komi-boot-preview] .hero-slide.active .komi-hub-hero-art');
     if(!image)return;
     window.firstBootHero=image;
     observer.disconnect();
    });
    observer.observe(document,{childList:true,subtree:true});
   });
   const errors=[];page.on('pageerror',err=>errors.push(err.message));
   let scans=0,requests=0,rpc=0;
   await page.route('https://**/*',route=>route.abort());
   await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0',route=>route.fulfill({path:process.env.KOMI_TEST_SUPABASE_SDK,contentType:'application/javascript'}));
   await page.route('**/rest/v1/rpc/get_homepage_public_watch_party*',route=>{rpc++;return route.fulfill({json:[]});});
   await page.route('**/rest/v1/komi_catalog_cards*',route=>{
    scans++;
    const url=new URL(route.request().url());
    return route.fulfill({json:url.searchParams.get('shikimori_id')==='gt.0'?[{
     shikimori_id:99001,data:{title:'Маяк в каталоге',year:'2026',shikiRating:8,episodeCount:1,syncStatus:'synced'}
    }]:[]});
   });
   let onRequested;
   const requested=new Promise(resolve=>{onRequested=resolve;});
   await page.route('**/api/home-feed?year=*',async route=>{
    requests++;
    onRequested();
    if(mode==='fallback'||(mode==='recover'&&requests===1))return route.fulfill({status:503});
    // An edge response arriving after the old 1.8 s cutoff should
    // still supply the shelf, without reading the full catalog.
    if(mode==='slow'||mode==='hung'||mode==='early-intent'){
     await new Promise(resolve=>setTimeout(resolve,mode==='slow'?2600:4500));
    }
    try{return await route.continue();}catch{}
   });
   await page.goto(base,{waitUntil:'domcontentloaded'});
   if(mode==='early-intent'){
    await requested;
    await page.keyboard.press('Control+k');
    await page.locator('#searchInput').fill('Маяк в каталоге');
    await page.waitForFunction(()=>window.eval('komiCatalogSearchReady'),null,{timeout:3000});
    await page.locator('#searchDropdown').getByText('Маяк в каталоге',{exact:false}).first().waitFor({state:'visible'});
    assert.equal(requests,1);assert.ok(scans>=2);
   }else if(mode==='slow'||mode==='recover'){
    await page.locator('html[data-komi-bounded-home="ready"]').waitFor({state:'attached',timeout:4500});
    await page.locator('#home-recent-rail a[href*="episode="]').first().waitFor({state:'attached'});
    if(mode==='slow'){
     assert.ok(await page.evaluate(()=>window.firstBootHero?.isConnected &&
       window.firstBootHero===document.querySelector('.hero-slide.active .komi-hub-hero-art')),
       'the first guest render must adopt the original daily Hero');
    }
    assert.equal(requests,mode==='recover'?2:1);assert.equal(scans,0);
   }else if(mode==='fallback'||mode==='hung'){
    await page.waitForFunction(()=>window.eval('komiCatalogSearchReady'),null,{timeout:12000});
    assert.equal(requests,mode==='fallback'?2:1);assert.ok(scans>=2);assert.equal(await page.locator('html[data-komi-bounded-home]').count(),0);
   }else{
    await page.locator('html[data-komi-bounded-home="ready"]').waitFor({state:'attached',timeout:10000});
    await page.locator('#home-recommendations-rail').waitFor({state:'attached'});
    await page.locator('#home-recent-rail a[href*="episode="]').first().waitFor({state:'attached'});
    await page.locator('#home-recommendations-rail').scrollIntoViewIfNeeded();
    await page.waitForTimeout(2800);
    assert.equal(requests,1);assert.equal(scans,0,"no full catalog before intent");assert.equal(rpc,0,"no Watch Party query from a guest");
    assert.equal(await page.evaluate(()=>window.eval('komiCatalogSearchReady')),false);
    if(mode==='browse'||mode==='desktop'){
     await page.goto(base+'/catalog',{waitUntil:'domcontentloaded'});
    }else{
     await page.keyboard.press('Control+k');
     await page.locator('#searchInput').fill('Маяк в каталоге');
    }
    await page.waitForFunction(()=>window.eval('komiCatalogSearchReady'),null,{timeout:12000});
    assert.ok(scans>=2);assert.equal(requests,1);
    if(mode==='search')await page.locator('#searchDropdown').getByText('Маяк в каталоге',{exact:false}).first().waitFor({state:'visible'});
   }
   assert.deepEqual(errors,[]);
   await cx.close();
  }
 }finally{global.fetch=oldFetch;await browser.close();await new Promise(ok=>server.close(ok));}
});
