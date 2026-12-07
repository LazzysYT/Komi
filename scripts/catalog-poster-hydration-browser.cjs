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
const aniLarge = 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx169999-QAtest.jpg';
const aniMedium = aniLarge.replace('/large/','/medium/');
const oldRows = Array.from({length:48},(_,i)=>({
  shikimori_id:4001+i,data:{title:'Будущий тайтл '+i,year:2099,shikiRating:9.9,poster:poster(4001+i)}
}));
const orderedRows = Array.from({length:48},(_,i)=>({
  shikimori_id:5001+i,data:{title:'Доступный тайтл '+i,year:2026,shikiRating:9,poster:poster(5001+i),
    syncStatus:'synced',episodeCount:3,mainEpisodeCount:3,extraEpisodeCount:0}
}));
const server = createServer(async(req,res)=>{
  const url = new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/catalog') return catalog(req,res);
  const file = path.resolve(root,'.'+(url.pathname==='/' ? '/index.html' : url.pathname));
  if(!file.startsWith(root+path.sep)) return res.writeHead(404).end();
  const mime = {'.html':'text/html','.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml'}[path.extname(file)];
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
    assert.equal(target.searchParams.get('order'),'catalog_watchable.desc,catalog_year.desc,catalog_rating.desc,shikimori_id.asc');
    assert.equal(target.searchParams.get('limit'),'24');
    return {ok:true,json:async()=>orderedRows};
  };
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
    for (const cover of ['shikimori','anilist']) for(const width of [320,375,390,768,1440]) {
      orderedRows[0].data.poster = cover === 'anilist' ? aniLarge : poster(5001);
      const page=await browser.newPage({viewport:{width,height:850}});
      const requests = [];
      const leadRequests = [];
      const serveImage = route => {
        const url = new URL(route.request().url());
        const cachedLead = url.pathname === '/api/poster' && url.searchParams.get('src') === aniMedium;
        if (cachedLead || url.href === aniMedium || url.href === aniLarge) {
          leadRequests.push(cachedLead ? 'cache' : url.href === aniMedium ? 'medium' : 'original');
          requests.push('5001');
          return route.fulfill({status:200,contentType:'image/gif',body:pixel});
        }
        const id = keyFromPoster(url.href);
        if (!id) return route.abort();
        requests.push(id);
        return route.fulfill({status:200,contentType:'image/gif',body:pixel});
      };
      await page.route('https://**/*',serveImage);
      await page.route('**/api/poster?*',serveImage);
      // Freeze app-main (not the styles) to measure the real server-rendered
      // geometry before the route can replace its own filter placeholders.
      let releaseApp;
      const appPending = new Promise(resolve => { releaseApp = resolve; });
      await page.route('**/app-main.js?*', async route => { await appPending; await route.continue(); });
      let initialGridTop;
      try {
        await page.goto('http://127.0.0.1:'+server.address().port+'/catalog', {waitUntil:'commit'});
        await page.waitForFunction(() => {
          if (!document.querySelector('[data-komi-ordered-catalog] > article')) return false;
          const styles = [...document.querySelectorAll('link[rel="stylesheet"][href]')]
            .filter(link => link.media !== 'print' && new URL(link.href).origin === location.origin);
          return styles.length > 0 && styles.every(link => link.sheet);
        });
        assert.equal(await page.locator('[data-komi-ordered-catalog] > article').count(),24);
        initialGridTop = await page.locator('[data-komi-ordered-catalog]').evaluate(grid =>
          grid.getBoundingClientRect().top + window.scrollY);
      } finally {
        releaseApp();
      }
      await page.waitForLoadState('load');
      const first = page.locator('.komi-catalog-card').first().locator('img');
      assert.equal(await first.getAttribute('fetchpriority'),'high');
      assert.equal(await first.getAttribute('loading'),'eager');
      await page.waitForFunction(()=>document.querySelector('.komi-catalog-card img')?.naturalWidth>0);
      const lowerPoster = page.locator('[data-komi-anime-id="5024"] img');
      assert.equal(await lowerPoster.getAttribute('src'),null);
      assert.ok(await lowerPoster.getAttribute('data-komi-poster-src'));
      assert.equal(requests.includes('5024'),false);
      const normalize=(mode,rows)=>page.evaluate(({mode,rows})=>{
        if(mode==='partial') {
          window.firstPoster = document.querySelector('[data-komi-anime-id="5001"] img');
          window.firstGrid = document.querySelector('[data-komi-ordered-catalog]');
        }
        animeList = rows.map(r=>({...r.data, id:String(r.shikimori_id)}));
        currentView='catalog';
        catalogInitialLoadComplete=true;
        catalogInitialLoadFailed=false;
        komiCatalogSearchReady=komiHomeCatalogReady=mode!=='partial';
        komiCatalogDubsLive=mode==='final';
        render();
        const current=document.querySelector('#komiCatalogGrid > article');
        return {
          first:current?.dataset.komiAnimeId,
          originalGrid:window.firstGrid===current?.parentNode,
          originalImage:window.firstPoster===current?.querySelector('img'),
          loaded:current?.querySelector('img')?.naturalWidth>0,
          watch:current?.querySelector('.komi-catalog-watch')?.getAttribute('aria-label') || null,
          focus:current?.contains(document.activeElement)
        };
      },{mode,rows});
      assert.deepEqual(await normalize('partial',oldRows),{first:'5001',originalGrid:true,originalImage:true,loaded:true,watch:null,focus:false});
      const hydratedGridTop = await page.locator('#komiCatalogGrid').evaluate(grid =>
        grid.getBoundingClientRect().top + window.scrollY);
      const built = await page.locator('#komiCatalogFirstPaintStyle').count();
      // Source-only desktop styles use a slightly different title baseline.
      const toolbarTolerance = width <= 768 || built ? 1 : 6;
      assert.ok(Math.abs(hydratedGridTop - initialGridTop) <= toolbarTolerance,
        width+'px: the SSR toolbar should reserve the same height as the live controls ('+
        initialGridTop+'px → '+hydratedGridTop+'px)');
      await page.locator('#komiCatalogGrid > article a').first().focus();
      assert.deepEqual(await normalize('cached',oldRows),{first:'5001',originalGrid:true,originalImage:true,loaded:true,watch:'Смотреть: Доступный тайтл 0',focus:true});
      assert.deepEqual(await normalize('final',[...oldRows,...orderedRows.slice().reverse()]),{first:'5001',originalGrid:true,originalImage:true,loaded:true,watch:'Смотреть: Доступный тайтл 0',focus:true});
      assert.equal(await first.getAttribute('fetchpriority'),'high');
      assert.equal(await first.getAttribute('loading'),'eager');
      assert.equal(requests.filter(id=>id==='5001').length,1);
      if (cover === 'anilist') assert.deepEqual(leadRequests,['cache']);
      assert.equal(requests.filter(id=>Number(id)<5001).length,0);
      await lowerPoster.scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>document.querySelector('[data-komi-anime-id="5024"] img')?.naturalWidth>0);
      assert.equal(requests.includes('5024'),true);
      await page.close();
      console.log('PASS '+cover+' '+width+'px: first cover requested once, kept through partial and full hydration; no requests for temporary rows.');
    }
    const spa = await browser.newPage({viewport:{width:390,height:850}});
    await spa.route('https://**/*',route=>route.abort());
    await spa.goto('http://127.0.0.1:'+server.address().port+'/',{waitUntil:'domcontentloaded'});
    await spa.evaluate(rows=>{
      window.firstScreenOptions=[];
      currentView='home';
      komiHomeCatalogReady=false;
      catalogInitialLoadFailed=false;
      _supabase={
        from(table) {
          return {
            select() { return this; },
            order(column, options) { window.firstScreenOptions.push([column,options.ascending]); return this; },
            limit(limit) { window.firstScreenOptions.push(['limit',limit]); return this; },
            async abortSignal() { return {data:table==='komi_catalog_first_screen'?rows.slice(0,24):[],error:null}; }
          };
        }
      };
      navigate('catalog');
    },orderedRows);
    try {
      await spa.waitForFunction(()=>document.querySelector('#komiCatalogGrid > article')?.dataset.komiAnimeId==='5001',null,{timeout:5000});
    } catch (error) {
      const state = await spa.evaluate(()=>({
        options:window.firstScreenOptions, firstCards:komiCatalogFirstCards?.length, ready:komiHomeCatalogReady,
        live:komiCatalogDubsLive, firstId:document.querySelector('#komiCatalogGrid > article')?.dataset.komiAnimeId
      }));
      throw new Error('Cold in-app catalog did not render the ordered first page: '+JSON.stringify(state),{cause:error});
    }
    assert.equal(await spa.locator('#komiCatalogGrid > article').count(),24);
    assert.deepEqual(await spa.evaluate(()=>window.firstScreenOptions),[
      ['catalog_watchable',false],['catalog_year',false],['catalog_rating',false],['shikimori_id',true],['limit',24]
    ]);
    await spa.close();
    console.log('PASS cold SPA navigation uses the same first 24 results and order as the public page.');
  } finally {global.fetch=realFetch;await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
