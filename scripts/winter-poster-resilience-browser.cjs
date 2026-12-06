/* Public winter shelf: timeout and same-title image fallback without loading the full rail. */
'use strict';
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

const root = path.resolve(process.env.KOMI_STATIC_TEST_ROOT || path.join(__dirname,'..'));
const winterIds = ['34798','759','55866','35839','4224','55115','31043','7311','52173','12355','36028','16417','1689','1530','18245','35838'];
const servedPixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
const mimeTypes = {'.html':'text/html','.css':'text/css','.js':'application/javascript','.svg':'image/svg+xml','.json':'application/json'};
const server = createServer(async (req,res) => {
  const {pathname}=new URL(req.url,'http://127.0.0.1');
  const file=path.resolve(root,'.'+(pathname==='/' ? '/index.html' : pathname));
  if (!file.startsWith(root+path.sep)) return res.writeHead(404).end();
  try {
    const data=await fs.readFile(file);
    res.setHeader('Content-Type',mimeTypes[path.extname(file)] || 'application/octet-stream');
    res.end(data);
  } catch {res.writeHead(404).end();}
});
const hung = new Set();
const decode = request => {
  const url=new URL(request.url());
  const proxied=url.hostname==='wsrv.nl';
  const direct=url.hostname==='shikimori.io';
  return {source:proxied?'cdn':direct?'origin':'other',id:(proxied ? url.searchParams.get('url') : direct ? url.pathname : '')?.match(/\/animes\/(\d+)\//)?.[1]};
};

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
    const page=await browser.newPage({viewport:{width:390,height:780},deviceScaleFactor:1,hasTouch:true,isMobile:true,reducedMotion:'no-preference'});
    const requested=[];
    const lateAttempts=new Set();
    await page.addInitScript(() => { Date.now=() => Date.parse('2026-12-15T12:00:00Z'); });
    await page.route('**/*',async route => {
      if(new URL(route.request().url()).origin===base) return route.continue();
      const {source,id}=decode(route.request());
      if(!winterIds.includes(id)) return route.abort();
      requested.push({source,id,at:performance.now()});
      if(id==='759') {
        hung.add(route);
        return;
      }
      const after=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      if(id==='55866' && source==='cdn') return route.abort();
      if(id==='34798' && source==='origin') await after(500);
      if(id==='34798' && source==='cdn' || id==='35839' && source==='cdn') {
        await after(5400);
        lateAttempts.add(id+':cdn');
      }
      if(id==='35839' && source==='origin') {
        await after(4500);
        lateAttempts.add(id+':origin-error');
        return route.abort().catch(()=>{}); // cancelled by the winning CDN
      }
      return route.fulfill({status:200,contentType:'image/gif',body:servedPixel}).catch(error=>{
        if(id!=='34798' || source!=='cdn') throw error; // this late CDN request may already be cancelled
      });
    });
    const card=id=>page.locator('#winter-picks [data-komi-anime-id="'+id+'"] .komi-discovery-poster');
    const rect=async id=>{
      const b=await card(id).boundingBox();
      return [Math.round(b.width),Math.round(b.height)];
    };
    await page.goto(base+'/#winter-picks',{waitUntil:'domcontentloaded'});
    const lookup=(id,state)=>page.locator('#winter-picks [data-komi-anime-id="'+id+'"] img[data-komi-poster-state="'+state+'"]');
    await lookup('759','loading').waitFor({timeout:6000});
    await lookup('34798','loading').evaluate(el=>window.oldWinterPrimary=el);
    const size=await rect('759');
    assert.equal(await lookup('759','loading').getAttribute('data-komi-poster-quiet'),null);
    assert.ok(!requested.some(x=>x.id==='35838'),'Far rail artwork remains deferred');
    await page.locator('#winter-picks-rail').evaluate(rail=>rail.scrollLeft=rail.children[1].offsetLeft-rail.children[0].offsetLeft);
    assert.ok(size[0]>0 && size[1]>0);
    assert.ok(Math.abs(size[1]/size[0]-1.5)<.025);
    const directWinner=lookup('34798','ready');
    await directWinner.waitFor({timeout:6500});
    const directWinMs=performance.now()-requested.find(hit=>hit.id==='34798' && hit.source==='cdn').at;
    assert.ok(directWinMs>=1750 && directWinMs<3600,'Direct poster should win near 2s; observed '+Math.round(directWinMs)+'ms');
    await directWinner.evaluate(el=>{
      window.winterDirectWinner=el;
      window.winterDirectMutations=[];
      new MutationObserver(records=>window.winterDirectMutations.push(...records.map(r=>r.attributeName)))
        .observe(el,{attributes:true,attributeOldValue:true,attributeFilter:['src','data-komi-poster-state']});
    });
    await lookup('55866','ready').waitFor({timeout:6500});
    const quiet = lookup('759','loading').and(page.locator('[data-komi-poster-quiet]'));
    await quiet.waitFor({timeout:6500});
    const hungSince=()=>performance.now()-requested.find(hit=>hit.id==='759' && hit.source==='cdn').at;
    assert.ok(hungSince()>=4250 && hungSince()<5750,'Shimmer should stop near 4.8s; observed '+Math.round(hungSince())+'ms');
    assert.deepEqual(await quiet.evaluate(el=>[getComputedStyle(el).animationName,getComputedStyle(el).backgroundImage]),['none','none']);
    const slowCdn=lookup('35839','ready');
    await slowCdn.waitFor({timeout:6500});
    assert.match(await slowCdn.getAttribute('src'),/^https:\/\/wsrv\.nl\//);
    assert.equal(await slowCdn.evaluate(el=>el.naturalWidth),1);
    assert.ok(requested.some(x=>x.id==='35839' && x.source==='origin'),'Direct fallback remains pending while CDN can win');
    assert.equal(await slowCdn.getAttribute('data-komi-poster-quiet'),null);
    await lookup('759','fallback').waitFor({state:'attached',timeout:6500});
    assert.ok(hungSince()>=7900 && hungSince()<9700,'Hard timeout should settle near 8.5s; observed '+Math.round(hungSince())+'ms');
    assert.deepEqual(await rect('759'),size,'Timeout must not resize the poster slot');
    assert.match(await card('759').evaluate(el=>getComputedStyle(el).backgroundImage),/gradient/,'Settled fallback paints the stable card background');
    assert.equal(await lookup('759','fallback').getAttribute('src'),'/anime-artwork.svg');
    assert.ok(lateAttempts.has('34798:cdn'));
    assert.ok(lateAttempts.has('35839:origin-error'));
    assert.match(await slowCdn.getAttribute('src'),/^https:\/\/wsrv\.nl\//,'Late direct-source error cannot overwrite the CDN winner');
    await page.evaluate(()=>{
      // A stale completion or error on the detached primary must not touch
      // the decoded replacement, even if it was already queued on teardown.
      window.oldWinterPrimary.dispatchEvent(new Event('load'));
      window.oldWinterPrimary.dispatchEvent(new Event('error'));
    });
    assert.deepEqual(await directWinner.evaluate(el=>[el===window.winterDirectWinner,window.winterDirectMutations]),[true,[]]);
    for(const id of ['34798','55866']){
      const image=lookup(id,'ready');
      assert.match(await image.getAttribute('src'),new RegExp('^https://shikimori\\.io/.*/animes/'+id+'/'));
      assert.equal(await image.evaluate(el=>el.naturalWidth),1,'The successful backup is the decoded image');
      const hits=requested.filter(row=>row.id===id);
      assert.equal(hits.filter(x=>x.source==='origin').length,1,'No double request for the winning source');
      assert.equal(hits[0].source,'cdn');
      assert.equal(hits[1].source,'origin');
      if(id==='34798') assert.ok(hits[1].at-hits[0].at>=1050 && hits[1].at-hits[0].at<3300,'Hung CDN is hedged without immediately downloading both images');
      if(id==='55866') assert.ok(hits[1].at-hits[0].at<1250,'Failed CDN switches immediately');
    }
    assert.ok(!requested.some(x=>x.id==='35838'),'Far rail artwork remains deferred');
    assert.ok(await card('35838').locator('img').getAttribute('data-komi-lazy-src'));
    await page.locator('#winter-picks-rail').evaluate(rail=>rail.scrollLeft=rail.scrollWidth);
    await lookup('35838','ready').waitFor({timeout:6500});
    assert.ok(requested.some(x=>x.id==='35838'&&x.source==='cdn'));
    console.log('PASS 390px: resolved source stays stable through late load/error; timeout preserves 2:3 geometry and deferred rail.');
    await page.close();

    for (const checkVisibility of [false,true]) {
      const routePage=await browser.newPage({viewport:{width:390,height:780},deviceScaleFactor:1,hasTouch:true,isMobile:true});
      const journey=[];
      await routePage.addInitScript(mockVisibility=>{
        Date.now=() => Date.parse('2026-12-15T12:00:00Z');
        if (mockVisibility) {
          let current='visible';
          Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>current});
          window.winterTestVisibility=value=>{current=value;document.dispatchEvent(new Event('visibilitychange'));};
          window.winterImageAttempts=[];
          const NativeImage=window.Image;
          window.Image=function(...args){
            const img=new NativeImage(...args);
            window.winterImageAttempts.push(img);
            return img;
          };
          window.Image.prototype=NativeImage.prototype;
        }
      },checkVisibility);
      await routePage.route('**/*', route=>{
        if(new URL(route.request().url()).origin===base) return route.continue();
        const hit=decode(route.request());
        if(!winterIds.includes(hit.id)) return route.abort();
        journey.push(hit);
        hung.add(route);
      });
      const requestFor=(source)=>routePage.waitForRequest(request=>decode(request).id==='34798' && decode(request).source===source,{timeout:8000});
      await Promise.all([requestFor('cdn'),routePage.goto(base+'/#winter-picks',{waitUntil:'domcontentloaded'})]);
      await routePage.locator('#winter-picks [data-komi-anime-id="34798"] img').evaluate((el,mockVisibility)=>{
        window.abandonedWinterPoster=el;
        if(mockVisibility) window.winterTestVisibility('hidden');
      },checkVisibility);
      if (checkVisibility) {
        await routePage.waitForTimeout(1700);
        assert.ok(!journey.some(hit=>hit.source==='origin'),'Hidden tab must not start a speculative origin request');
        await Promise.all([requestFor('origin'),routePage.evaluate(()=>window.winterTestVisibility('visible'))]);
        await routePage.evaluate(()=>{
          window.abandonedWinterBackup=window.winterImageAttempts.find(img=>img.src.startsWith('https://shikimori.io/') && img.src.includes('/animes/34798/'));
        });
      }
      const earlierRequests=journey.length;
      await routePage.locator('.komi-bottom-nav a[data-komi-route="catalog"]').click();
      await routePage.waitForURL('**/catalog');
      await routePage.waitForFunction(()=>!window.abandonedWinterPoster.isConnected && !window.abandonedWinterPoster.hasAttribute('src'));
      if(checkVisibility) assert.equal(await routePage.evaluate(()=>window.abandonedWinterBackup?.getAttribute('src')),null,'Navigation aborts an in-flight backup');
      await routePage.waitForTimeout(1750);
      assert.equal(journey.length,earlierRequests,'Departing the shelf stops future CDN/origin attempts');
      await routePage.close();
    }
    console.log('PASS 390px: navigation cancels pending winter work; visibility guard suspends hedges until foreground.');
  } finally {
    await Promise.all([...hung].map(route=>route.abort().catch(()=>{})));
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
