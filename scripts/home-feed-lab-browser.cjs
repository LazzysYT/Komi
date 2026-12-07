'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {gzipSync}=require('node:zlib');
const root=path.resolve(__dirname,'..');
const feed=require('../experiments/home-preview-data.json');
const handler=require('../api/home-feed-lab');
const type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp'};
test('fixture endpoint is disabled in production and on other preview branches',()=>{
 const prev=[process.env.VERCEL_ENV,process.env.VERCEL_GIT_COMMIT_REF];
 try {
 for(const [env,ref] of [['production','test/bounded-home-feed'],['preview','main'],['preview','test/bounded-home-feed']]){
  process.env.VERCEL_ENV=env;process.env.VERCEL_GIT_COMMIT_REF=ref;
  const res={statusCode:200,setHeader(){},end(body){this.body=body;}};
  handler({method:'GET'},res);
  assert.equal(res.statusCode,env==='preview'&&ref==='test/bounded-home-feed'?200:404);
  if(res.body)assert.equal(JSON.parse(res.body).railIds.length,28);
 }
 }finally{ for(const [i,name] of ['VERCEL_ENV','VERCEL_GIT_COMMIT_REF'].entries()){
  if(prev[i]===undefined)delete process.env[name];else process.env[name]=prev[i];
 }}
});
test('mobile guest uses borrowed public rows only on home; catalog/search and fallback are still complete',{timeout:45000},async()=>{
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://local').pathname;
  if(pathname==='/api/home-feed-lab')return handler(req,res);
  const target=path.resolve(root,'.'+(pathname==='/'||pathname==='/catalog'?'/index.html':pathname));
  if(!target.startsWith(root+'/')||!fs.existsSync(target)||!fs.statSync(target).isFile()){res.statusCode=404;res.end();return;}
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
  assert.match(fs.readFileSync(path.join(root,'index.html'),'utf8'),/name="komi-bounded-home-lab"/,'build this test with the lab branch environment');
  for(const mode of ['browse','search','fallback']){
   const cx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
   const page=await cx.newPage();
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
   await page.route('**/api/home-feed-lab',route=>{
    requests++;
    return mode==='fallback'?route.fulfill({status:503}):route.continue();
   });
   await page.goto(base,{waitUntil:'domcontentloaded'});
   if(mode==='fallback'){
    await page.waitForFunction(()=>window.eval('komiCatalogSearchReady'),null,{timeout:12000});
    assert.equal(requests,1);assert.ok(scans>=2);assert.equal(await page.locator('html[data-komi-bounded-home]').count(),0);
   }else{
    await page.locator('html[data-komi-bounded-home="ready"]').waitFor({state:'attached',timeout:10000});
    await page.locator('#home-recommendations-rail').waitFor({state:'attached'});
    await page.locator('#home-recent-rail a[href*="episode="]').first().waitFor({state:'attached'});
    await page.locator('#home-recommendations-rail').scrollIntoViewIfNeeded();
    await page.waitForTimeout(2800);
    assert.equal(requests,1);assert.equal(scans,0,"no full catalog before intent");assert.equal(rpc,0,"no Watch Party query from a guest");
    assert.equal(await page.evaluate(()=>window.eval('komiCatalogSearchReady')),false);
    if(mode==='browse'){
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
 }finally{await browser.close();await new Promise(ok=>server.close(ok));}
});
