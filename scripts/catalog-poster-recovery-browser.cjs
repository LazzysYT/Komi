/* Test public SSR and hydrated catalog with reproducibly slow/broken images. */
'use strict';
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const catalog = require('../api/catalog');
const root = path.resolve(__dirname, '..');
const poster = id => 'https://shikimori.io/uploads/poster/animes/'+id+'/cover.jpeg';
const rows = Array.from({length:55},(_,i)=>({
  shikimori_id:4501+i,data:{title:i===0?'Тест быстрого резерва':'Тестовая карточка '+i,year:2026,shikiRating:i===0?9:8,poster:poster(4501+i)}
}));
const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
const server = createServer(async(req,res)=>{
  const url = new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/catalog')return catalog(req,res);
  const file = path.resolve(root,'.'+url.pathname);
  if(!file.startsWith(root+path.sep))return res.writeHead(404).end();
  const mime = {'.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml'}[path.extname(file)];
  try {res.setHeader('Content-Type',mime||'application/octet-stream');res.end(await fs.readFile(file));}
  catch {res.writeHead(404).end();}
});
(async()=>{
  const originalFetch=global.fetch;
  // Visible SSR artwork is used only for the correctly ordered optional route.
  // Default JS visits see a poster-free skeleton, tested separately.
  const originalFlag=process.env.KOMI_CATALOG_ORDERED_FIRST_SCREEN;
  process.env.KOMI_CATALOG_ORDERED_FIRST_SCREEN='1';
  global.fetch=async url=>{
    assert.equal(new URL(url).pathname,'/rest/v1/komi_catalog_first_screen');
    return {ok:true,json:async()=>rows};
  };
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
    for (const width of [390,1440]) {
      const page=await browser.newPage({viewport:{width,height:850}});
      const seen=[];
      const errors=[];
      let releaseSlowResponses, releaseAuthSdk;
      const deferredAuthSdk=new Promise(resolve=>{releaseAuthSdk=resolve;});
      const slowResponses=new Promise(resolve=>{releaseSlowResponses=resolve;});
      page.on('pageerror',error=>errors.push(error.message));
      await page.route('https://**/*',async route=>{
        const source=new URL(route.request().url());
        if (source.hostname==='cdn.jsdelivr.net' && source.pathname.includes('supabase-js')) {
          await deferredAuthSdk;
          return route.abort().catch(()=>{});
        }
        const proxy=source.hostname==='wsrv.nl';
        const destination=proxy ? new URL(source.searchParams.get('url')||source.href) : source;
        const id=Number(destination.pathname.match(/\/animes\/(\d+)\/cover\.jpeg$/)?.[1]);
        if (!id || id<4501 || id>4555) return route.abort();
        seen.push({id,proxy});
        // 4501 CDN stalls but direct succeeds; 4502 CDN wins; 4503 both fail;
        // 4549 starts no probes offscreen, then both attempts stall.
        if ((id===4501&&proxy)||id===4549) {
          await slowResponses;
          return route.abort().catch(()=>{});
        }
        if (id===4503) return route.fulfill({status:404,body:'missing'});
        return route.fulfill({status:200,contentType:'image/gif',body:pixel,headers:{'Cache-Control':'no-store'}});
      });
      try {
        await page.goto('http://127.0.0.1:'+server.address().port+'/catalog',{waitUntil:'commit'});
        const select=id=>'[data-komi-anime-id="'+id+'"] .komi-discovery-poster img';
        const first=page.locator(select(4501));
        assert.equal(await first.getAttribute('fetchpriority'),'high');
        await page.waitForFunction(({selector,src})=>{
          const img=document.querySelector(selector);
          return img?.src===src&&img.naturalWidth>0;
        },{selector:select(4501),src:poster(4501)},{timeout:5000});
        assert.equal(await page.evaluate(()=>typeof render),'undefined','Early SSR recovery must not depend on the external auth SDK');
        releaseAuthSdk();
        await page.waitForLoadState('domcontentloaded');
        assert.equal(seen.filter(a=>a.id===4501&&a.proxy).length,1);
        assert.equal(seen.filter(a=>a.id===4501&&!a.proxy).length,1,'Reuse the actual decoded fallback element');
        await page.waitForFunction(selector=>document.querySelector(selector)?.naturalWidth>0,select(4502));
        assert.equal(seen.filter(a=>a.id===4502&&!a.proxy).length,0,'Fast CDN must not load a backup');
        await page.locator(select(4503)).scrollIntoViewIfNeeded();
        await page.waitForFunction(selector=>{
          const image=document.querySelector(selector);
          return image?.getAttribute('src')==='/anime-artwork.svg' && image.naturalWidth>0;
        },select(4503),{timeout:4000});
        assert.equal(seen.some(a=>a.id===4549&&!a.proxy),false,'Offscreen poster must not start an origin probe');
        await first.evaluate(img=>{window.selectedRecoveredPoster=img;});
        await page.evaluate(data=>{
          animeList=data.map(r=>({...r.data,id:String(r.shikimori_id)}));
          currentView='catalog';catalogInitialLoadComplete=true;catalogInitialLoadFailed=false;
          komiCatalogSearchReady=komiHomeCatalogReady=komiCatalogDubsLive=true;
          komiCatalogFirstCards=null; // Match the live scan's readiness, not a cached SSR seed.
          render();
        },rows);
        assert.equal(await first.evaluate(img=>img===window.selectedRecoveredPoster),true,'Hydration must retain a recovered origin');
        await page.locator('#komiCatalogSearchInput').fill('Тест быстрого резерва');
        assert.equal(await first.evaluate(img=>img===window.selectedRecoveredPoster),true,'Filtered grid must retain a recovered origin');
        await page.locator('#komiCatalogSearchInput').fill('');
        assert.equal(await first.evaluate(img=>img===window.selectedRecoveredPoster),true,'Clearing the filter must retain a recovered origin');
        const more=page.getByRole('button',{name:/Показать ещё/});
        await more.click();
        if(width<768) await more.click();
        const hung=page.locator(select(4549));
        await hung.scrollIntoViewIfNeeded();
        await page.waitForFunction(selector=>{
          const img=document.querySelector(selector);
          return img?.getAttribute('src')==='/anime-artwork.svg' && img.naturalWidth>0;
        },select(4549),{timeout:11000});
        assert.equal(seen.filter(a=>a.id===4549&&!a.proxy).length,1,'A visible hanging card gets one bounded origin attempt');
        assert.equal(await first.evaluate(img=>img===window.selectedRecoveredPoster),true,'Pagination must not replace a decoded poster');
        assert.deepEqual(errors,[]);
        console.log('PASS '+width+'px: fast CDN, stalled CDN with direct win, total failure, hydration/filter and pagination');
      } finally {
        releaseSlowResponses();
        releaseAuthSdk();
        await page.close();
      }
    }
    const crowded=await browser.newPage({viewport:{width:1440,height:920}});
    let release;
    const stalled=new Promise(resolve=>{release=resolve;});
    const attempts=[];
    try {
      await crowded.route('https://**/*',async route=>{
        const source=new URL(route.request().url());
        const proxy=source.hostname==='wsrv.nl';
        const original=proxy && source.searchParams.get('url');
        const target=original ? new URL(original) : source;
        const id=Number(target.pathname.match(/\/animes\/(\d+)\/cover\.jpeg$/)?.[1]);
        if (id<4501 || id>4555 || !id) return route.abort();
        if (!proxy) attempts.push(id);
        if (id>=4501 && id<=4505 && (proxy || id<4505)) {
          await stalled;
          return route.abort().catch(()=>{});
        }
        return route.fulfill({status:200,contentType:'image/gif',body:pixel});
      });
      await crowded.goto('http://127.0.0.1:'+server.address().port+'/catalog',{waitUntil:'domcontentloaded'});
      const fifth='[data-komi-anime-id="4505"] img';
      await crowded.locator(fifth).scrollIntoViewIfNeeded();
      await crowded.waitForFunction(({selector,src})=>{
        const img=document.querySelector(selector);
        return img?.src===src && img.naturalWidth>0;
      },{selector:fifth,src:poster(4505)},{timeout:7800});
      assert.deepEqual(attempts.filter(id=>id>=4501&&id<=4505),[4501,4502,4503,4504,4505]);
      console.log('PASS 1440px: fifth visible origin recovers while four stalled requests would occupy the backup limit');
    } finally {release();await crowded.close();}
  } finally {
    if (originalFlag===undefined) delete process.env.KOMI_CATALOG_ORDERED_FIRST_SCREEN;
    else process.env.KOMI_CATALOG_ORDERED_FIRST_SCREEN=originalFlag;
    global.fetch=originalFetch;await browser?.close();await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
