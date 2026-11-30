/* Local fixture of ordered SSR, partial catalogue upgrade and complete hydration. */
'use strict';
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const catalog = require('../api/catalog');
const root = path.resolve(__dirname,'..');
const poster = id => 'https://shikimori.io/uploads/poster/animes/'+id+'/cover.jpeg';
const oldRows = Array.from({length:48},(_,i)=>({
  shikimori_id:4001+i,data:{title:'Старый тайтл '+i,year:2000,shikiRating:8,poster:poster(4001+i)}
}));
const orderedRows = Array.from({length:48},(_,i)=>({
  shikimori_id:5001+i,data:{title:'Актуальный тайтл '+i,year:2026,shikiRating:9,poster:poster(5001+i)}
}));
const server = createServer(async(req,res)=>{
  const url = new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/catalog') return catalog(req,res);
  const file = path.resolve(root,'.'+url.pathname);
  if(!file.startsWith(root+path.sep)) return res.writeHead(404).end();
  const mime = {'.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml'}[path.extname(file)];
  try {res.setHeader('Content-Type',mime||'application/octet-stream');res.end(await fs.readFile(file));}
  catch {res.writeHead(404).end();}
});
const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
const keyFromPoster = url => new URL(url).searchParams.get('url')?.match(/\/animes\/(\d+)\//)?.[1];
(async()=>{
  process.env.KOMI_CATALOG_ORDERED_FIRST_SCREEN='1';
  const realFetch = global.fetch;
  global.fetch=async url=>{
    const target = new URL(url);
    assert.equal(target.pathname,'/rest/v1/komi_catalog_first_screen');
    assert.equal(target.searchParams.get('order'),'catalog_year.desc,catalog_rating.desc,shikimori_id.asc');
    return {ok:true,json:async()=>orderedRows};
  };
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
    for(const width of [390,1440]) {
      const page=await browser.newPage({viewport:{width,height:850}});
      const requests = [];
      await page.route('https://**/*',route=>{
        const id = keyFromPoster(route.request().url());
        if (!id) return route.abort();
        requests.push(id);
        return route.fulfill({status:200,contentType:'image/gif',body:pixel});
      });
      await page.goto('http://127.0.0.1:'+server.address().port+'/catalog');
      const first = page.locator('.komi-catalog-card').first().locator('img');
      assert.equal(await first.getAttribute('fetchpriority'),'high');
      assert.equal(await first.getAttribute('loading'),'eager');
      await page.waitForFunction(()=>document.querySelector('.komi-catalog-card img')?.naturalWidth>0);
      const normalize=(mode,rows)=>page.evaluate(({mode,rows})=>{
        if(mode==='partial') {
          window.firstPoster = document.querySelector('[data-komi-anime-id="5001"] img');
          window.firstGrid = document.querySelector('[data-komi-ordered-catalog]');
        }
        animeList = rows.map(r=>({...r.data, id:String(r.shikimori_id)}));
        currentView='catalog';
        catalogInitialLoadComplete=true;
        catalogInitialLoadFailed=false;
        komiCatalogSearchReady=komiHomeCatalogReady=mode==='final';
        render();
        const current=document.querySelector('#komiCatalogGrid > article');
        return {
          first:current?.dataset.komiAnimeId,
          originalGrid:window.firstGrid===current?.parentNode,
          originalImage:window.firstPoster===current?.querySelector('img'),
          loaded:current?.querySelector('img')?.naturalWidth>0,
          watch:!!current?.querySelector('.komi-catalog-watch')
        };
      },{mode,rows});
      assert.deepEqual(await normalize('partial',oldRows),{first:'5001',originalGrid:true,originalImage:true,loaded:true,watch:false});
      assert.deepEqual(await normalize('final',[...oldRows,...orderedRows]),{first:'5001',originalGrid:false,originalImage:true,loaded:true,watch:true});
      assert.equal(await first.getAttribute('fetchpriority'),'high');
      assert.equal(await first.getAttribute('loading'),'eager');
      assert.equal(requests.filter(id=>id==='5001').length,1);
      assert.equal(requests.filter(id=>Number(id)<5001).length,0);
      await page.close();
      console.log('PASS '+width+'px: first cover requested once, kept through partial and full hydration; no requests for temporary rows.');
    }
  } finally {global.fetch=realFetch;await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
