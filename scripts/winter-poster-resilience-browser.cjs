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
    let losingError;
    const sawLosingError=new Promise(resolve=>{losingError=resolve;});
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
        losingError();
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
    assert.ok(size[0]>0 && size[1]>0);
    assert.ok(Math.abs(size[1]/size[0]-1.5)<.025);
    const directWinner=lookup('34798','ready');
    await directWinner.waitFor({timeout:6500});
    const directWinMs=performance.now()-requested.find(hit=>hit.id==='34798' && hit.source==='cdn').at;
    assert.ok(directWinMs>=2700 && directWinMs<5000,'Direct poster wins after the ~2.6s guard; observed '+Math.round(directWinMs)+'ms');
    await directWinner.evaluate(el=>{
      window.winterDirectWinner=el;
      window.winterDirectMutations=[];
      new MutationObserver(records=>window.winterDirectMutations.push(...records.map(r=>r.attributeName)))
        .observe(el,{attributes:true,attributeOldValue:true,attributeFilter:['src','data-komi-poster-state']});
    });
    await lookup('55866','ready').waitFor({timeout:6500});
    await page.locator('#winter-picks-rail').evaluate(rail=>rail.scrollLeft=rail.children[1].offsetLeft-rail.children[0].offsetLeft);
    const quiet = lookup('759','loading').and(page.locator('[data-komi-poster-quiet]'));
    await quiet.waitFor({timeout:6500});
    const hungSince=()=>performance.now()-requested.find(hit=>hit.id==='759' && hit.source==='cdn').at;
    assert.ok(hungSince()>=4250 && hungSince()<5750,'Shimmer should stop near 4.8s; observed '+Math.round(hungSince())+'ms');
    assert.deepEqual(await quiet.evaluate(el=>[getComputedStyle(el).animationName,getComputedStyle(el).backgroundImage,
      getComputedStyle(el.parentElement,'::before').animationName]),['none','none','none']);
    await lookup('759','fallback').waitFor({state:'attached',timeout:6500});
    assert.ok(hungSince()>=7900 && hungSince()<9700,'Hard timeout should settle near 8.5s; observed '+Math.round(hungSince())+'ms');
    assert.deepEqual(await rect('759'),size,'Timeout must not resize the poster slot');
    const fallback = lookup('759','fallback');
    assert.equal(await fallback.getAttribute('src'),'/anime-artwork.svg');
    await page.waitForFunction(()=>document.querySelector('#winter-picks [data-komi-anime-id="759"] img[data-komi-poster-state="fallback"]')?.naturalWidth > 0);
    assert.equal(await fallback.isVisible(),true);
    const fallbackStyle=await fallback.evaluate(el=>({
      imageOpacity:getComputedStyle(el).opacity,
      monogram:getComputedStyle(el.parentElement,'::before').content,
      label:el.getAttribute('aria-label'), alt:el.alt
    }));
    assert.equal(fallbackStyle.imageOpacity,'1');
    assert.equal(fallbackStyle.monogram,'none');
    const cover=card('759').locator('.komi-missing-cover');
    assert.ok(await cover.isVisible());
    assert.ok((await cover.textContent()).trim().length>0);
    assert.equal(fallbackStyle.label,'Постер недоступен','The fallback remains accessible');
    assert.equal(fallbackStyle.alt,'','No visible native broken-image text');
    assert.notEqual(await card('759').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)','Settled slot retains an opaque backing');
    const slowCdn=lookup('35839','ready');
    await slowCdn.waitFor({timeout:6500});
    assert.match(await slowCdn.getAttribute('src'),/^https:\/\/wsrv\.nl\//);
    assert.equal(await slowCdn.evaluate(el=>el.naturalWidth),1);
    assert.ok(requested.some(x=>x.id==='35839' && x.source==='origin'),'A valid CDN at 5.4s still wins against a pending direct request');
    assert.equal(await slowCdn.getAttribute('data-komi-poster-quiet'),null);
    let lateDeadline;
    try {
      await Promise.race([sawLosingError,new Promise((_,reject)=>{
        lateDeadline=setTimeout(()=>reject(Error('Missing late error fixture')),4000);
      })]);
    } finally {clearTimeout(lateDeadline);}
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
      assert.ok(hits[1].at-hits[0].at>=2250 && hits[1].at-hits[0].at<4700,'Direct request respects the cold-start delay, even when CDN already failed');
      assert.deepEqual(await image.evaluate(el=>[el.fetchPriority,el.decoding]),['low','async']);
    }
    const beforeHydration=requested.filter(hit=>hit.id==='34798').length;
    await page.evaluate(()=>{
      const container=document.getElementById('mainContainer');
      const home=container.querySelector('.komi-home-discovery');
      // Match app-main's inert markup preparation. Cloning eager live images
      // into the active document can itself start requests before hydration.
      const markup=document.createElement('template');
      markup.innerHTML=home.outerHTML;
      const incoming=markup.content.firstElementChild;
      const shelf=incoming.querySelector('#winter-picks');
      const rail=shelf.querySelector('#winter-picks-rail');
      const template=incoming.ownerDocument.createElement('template');
      template.setAttribute('data-komi-lazy-shelf','');
      for (const image of rail.querySelectorAll('img')) {
        image.dataset.komiLazySrc ||= komiCachedPosterUrl(image.dataset.posterDirect);
        image.setAttribute('src','/anime-artwork.svg');
      }
      template.content.append(...rail.children);
      rail.replaceChildren(template);
      rail.classList.add('komi-home-rail-pending');
      rail.setAttribute('aria-busy','true');
      shelf.querySelector('.komi-home-subtitle').textContent='Обновлённая подборка';
      KomiHomeDiscovery.patch(container,incoming.outerHTML,home.dataset.komiHomeOwner,{preparedHome:incoming,retainPublic:true});
      KomiHomeDiscovery.afterRender(container);
    });
    assert.equal(await page.locator('#winter-picks .komi-home-subtitle').textContent(),'Обновлённая подборка');
    assert.equal(await directWinner.evaluate(el=>el===window.winterDirectWinner),true,'A shelf refresh retains its decoded poster node');
    assert.ok(!requested.some(x=>x.id==='35838'),'Far rail artwork remains deferred');
    assert.ok(await card('35838').locator('img').getAttribute('data-komi-lazy-src'));
    await page.locator('#winter-picks-rail').evaluate(rail=>rail.scrollLeft=rail.scrollWidth);
    await lookup('35838','ready').waitFor({timeout:6500});
    assert.equal(requested.filter(hit=>hit.id==='34798').length,beforeHydration,'A shelf refresh never refetches its retained artwork');
    assert.ok(requested.some(x=>x.id==='35838'&&x.source==='cdn'));
    console.log('PASS 390px: resolved source stays stable through late load/error; timeout preserves 2:3 geometry and deferred rail.');
    await page.close();

    for (const checkVisibility of [false,true]) {
      const routePage=await browser.newPage({viewport:{width:390,height:780},deviceScaleFactor:1,hasTouch:true,isMobile:true});
      const journey=[];
      await routePage.addInitScript(mockVisibility=>{
        Date.now=() => Date.parse('2026-12-15T12:00:00Z');
        const pushState=history.pushState;
        history.pushState=function(...args) {
          const result=pushState.apply(this,args);
          if(location.pathname==='/catalog') window.winterDepartedAt=performance.timeOrigin+performance.now();
          return result;
        };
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
        journey.push({...hit,url:route.request().url(),started:route.request().timing().startTime});
        hung.add(route);
      });
      const requestFor=(source)=>routePage.waitForRequest(request=>decode(request).id==='34798' && decode(request).source===source,{timeout:8000});
      await Promise.all([requestFor('cdn'),routePage.goto(base+'/#winter-picks',{waitUntil:'domcontentloaded'})]);
      await routePage.locator('#winter-picks [data-komi-anime-id="34798"] img').evaluate((el,mockVisibility)=>{
        window.abandonedWinterPoster=el;
        if(mockVisibility) window.winterTestVisibility('hidden');
      },checkVisibility);
      if (checkVisibility) {
        await routePage.waitForTimeout(2800);
        assert.ok(!journey.some(hit=>hit.source==='origin'),'Hidden tab must not start a speculative origin request');
        await Promise.all([requestFor('origin'),routePage.evaluate(()=>window.winterTestVisibility('visible'))]);
        await routePage.evaluate(()=>{
          window.abandonedWinterBackup=window.winterImageAttempts.find(img=>img.src.startsWith('https://shikimori.io/') && img.src.includes('/animes/34798/'));
        });
      }
      await routePage.locator('.komi-bottom-nav a[data-komi-route="catalog"]').click();
      await routePage.waitForURL('**/catalog');
      const departedAt=await routePage.evaluate(()=>window.winterDepartedAt);
      assert.ok(Number.isFinite(departedAt));
      await routePage.waitForFunction(()=>!window.abandonedWinterPoster.isConnected && !window.abandonedWinterPoster.hasAttribute('src'));
      if(checkVisibility) assert.equal(await routePage.evaluate(()=>window.abandonedWinterBackup?.getAttribute('src')),null,'Navigation aborts an in-flight backup');
      await routePage.waitForTimeout(2750);
      assert.deepEqual(journey.filter(hit=>hit.started>=departedAt),[],'Departing the shelf stops future CDN/origin attempts');
      assert.equal(new Set(journey.map(hit=>hit.url)).size,journey.length,'An active rail requests each rendition URL only once');
      await routePage.goBack();
      await routePage.waitForFunction(()=>document.querySelector('#winter-picks [data-komi-anime-id="34798"] img')!==null);
      assert.ok(await routePage.evaluate(()=>document.querySelector('#winter-picks [data-komi-anime-id="34798"] img')!==window.abandonedWinterPoster),'Back mounts independent new artwork');
      await routePage.close();
    }
    console.log('PASS 390px: navigation and Back isolate pending winter work; visibility guard suspends hedges until foreground.');

    const restored=await browser.newPage({viewport:{width:390,height:780},deviceScaleFactor:1,hasTouch:true,isMobile:true});
    await restored.addInitScript(()=>{Date.now=()=>Date.parse('2026-12-15T12:00:00Z');});
    const restoreHits=[];
    await restored.route('**/*',route=>{
      if(new URL(route.request().url()).origin===base)return route.continue();
      const hit=decode(route.request());
      if(!winterIds.includes(hit.id))return route.abort();
      restoreHits.push(hit);
      if(hit.id==='34798' && hit.source==='origin')return route.fulfill({status:200,contentType:'image/gif',body:servedPixel});
      hung.add(route);
    });
    await Promise.all([
      restored.waitForRequest(r=>decode(r).id==='34798' && decode(r).source==='cdn',{timeout:8000}),
      restored.goto(base+'/#winter-picks',{waitUntil:'commit'})
    ]);
    await restored.waitForFunction(()=>document.readyState!=='loading' && typeof window.komiActivateWinterPoster==='function');
    await restored.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
    await restored.waitForTimeout(8700);
    assert.equal(restoreHits.some(hit=>hit.source==='origin'),false,'Frozen page must not start a backup');
    const restoredArt=restored.locator('#winter-picks [data-komi-anime-id="34798"] img');
    assert.match(await restoredArt.getAttribute('src'),/^https:\/\/wsrv\.nl/);
    await restored.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    await restored.waitForFunction(()=>document.querySelector('#winter-picks [data-komi-anime-id="34798"] img')?.currentSrc.startsWith('https://shikimori.io/'),{}, {timeout:8000});
    assert.equal(restoreHits.filter(hit=>hit.id==='34798' && hit.source==='origin').length,1);
    console.log('PASS 390px: frozen page does not age the poster deadline; one restored reserve wins.');
    await restored.close();

    const overlay=await browser.newPage();
    await overlay.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==base || url.pathname==='/app-main.js')return route.abort();
      return route.continue();
    });
    await overlay.goto(base+'/?anime=34798',{waitUntil:'domcontentloaded'});
    assert.equal(await overlay.locator('#komiWatchEntry').isVisible(),true);
    await overlay.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
    assert.equal(await overlay.locator('#komiWatchEntry').isVisible(),false);
    await overlay.evaluate(()=>{
      document.documentElement.classList.add('komi-watch-entry');
      dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    });
    assert.equal(await overlay.locator('#komiWatchEntry').isVisible(),false);
    console.log('PASS legacy watch overlay: hidden before freezing and after restoring.');
    await overlay.close();

    const gatePage=await browser.newPage({viewport:{width:390,height:780},deviceScaleFactor:1,hasTouch:true,isMobile:true});
    const gated=[];
    await gatePage.addInitScript(()=>{Date.now=()=>Date.parse('2026-12-15T12:00:00Z');});
    await gatePage.route('**/*',route=>{
      const requestUrl=new URL(route.request().url());
      if(requestUrl.origin===base) {
        if(route.request().resourceType()==='image' && requestUrl.pathname.startsWith('/assets/hero/')){
          hung.add(route);
          return;
        }
        return route.continue();
      }
      const hit=decode(route.request());
      if(!winterIds.includes(hit.id)) return route.abort();
      gated.push({...hit,at:performance.now()});
      if(hit.source==='cdn') return route.abort(); // even a known primary failure must await the Hero guard
      return route.fulfill({status:200,contentType:'image/gif',body:servedPixel});
    });
    const takeWinterRequest=(id,source)=>gatePage.waitForRequest(req=>{const r=decode(req);return r.id===id&&r.source===source;},{timeout:7500});
    await Promise.all([takeWinterRequest('34798','cdn'),gatePage.goto(base+'/#winter-picks',{waitUntil:'domcontentloaded'})]);
    await gatePage.waitForFunction(()=>{
      const img=document.querySelector('#heroSlider .hero-slide.active .komi-hub-hero-art');
      return img?.src.includes('/assets/hero/') && !img.complete && document.readyState!=='complete';
    });
    const lastMap=gatePage.locator('#winter-picks-rail');
    await Promise.all([takeWinterRequest('35838','cdn'),lastMap.evaluate(rail=>rail.scrollLeft=rail.scrollWidth)]);
    assert.ok(await gatePage.evaluate(()=>{
      const rail=document.getElementById('winter-picks-rail');
      const first=rail.querySelector('[data-komi-anime-id="34798"] img');
      return first.getBoundingClientRect().right<=rail.getBoundingClientRect().left;
    }),'First poster is really clipped out by the horizontal rail');
    await gatePage.waitForTimeout(3000);
    assert.ok(!gated.some(x=>x.source==='origin'),'No direct requests while the Hero is pending, even after the first-source wait');
    await gatePage.locator('#winter-picks [data-komi-anime-id="35838"] img[data-komi-poster-state="ready"]').waitFor({timeout:5000});
    const lastDirect=gated.find(x=>x.id==='35838'&&x.source==='origin');
    const lastCdn=gated.find(x=>x.id==='35838'&&x.source==='cdn');
    assert.ok(lastDirect.at-lastCdn.at>=3700 && lastDirect.at-lastCdn.at<6400,'Finite Hero release permits a visible card to recover');
    assert.ok(!gated.some(x=>x.id==='34798'&&x.source==='origin'),'An offscreen poster never begins a fallback after the gate opens');
    await Promise.all([takeWinterRequest('34798','origin'),lastMap.evaluate(rail=>rail.scrollLeft=0)]);
    await gatePage.locator('#winter-picks [data-komi-anime-id="34798"] img[data-komi-poster-state="ready"]').waitFor({timeout:5000});
    await gatePage.close();
    console.log('PASS 390px: hanging Hero blocks early direct work; finite release serves the visible, horizontally clipped rail only.');
  } finally {
    await Promise.all([...hung].map(route=>route.abort().catch(()=>{})));
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
