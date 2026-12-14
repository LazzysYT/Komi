/* Cold and returning-user reload: keep the daily hero paired through hydration. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const base=process.env.KOMI_TEST_URL||'http://127.0.0.1:8765/';
const curatedIds=['61316','61469','61967','60636','59978'];
const dailyLead=curatedIds[0];
const dailyArtworkPath='/assets/hero/daily/61316-f7StpjhGI5xdIecti2jQkQY38ovv2.webp';
const dailyArtwork=new URL(dailyArtworkPath,base).href;
const seed={};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../komi-home-seed.js'),'utf8'),seed);
const dailySeedTitle=seed.KomiHomeSeed.find(anime=>String(anime.id)===dailyLead)?.title;
assert.ok(dailySeedTitle,'The daily lead must have a bundled seed title');
const imageFixture='<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="#43606f"/></svg>';
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const make=(id,year,score)=>({
  shikimori_id:id,updated_at:new Date().toISOString(),
  data:{title:'First paint '+id,poster:'https://cdn.example.org/'+id+'.jpg',
    year:String(year),shikiRating:score,type:'Сериал',
    genres:['Экшен'],episodeCount:12,episodes:[]}
});
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
  const width=Number(process.env.KOMI_HOME_TEST_WIDTH)||1280;
  const context=await browser.newContext({viewport:{width,height:800},reducedMotion:'reduce'});
  const page=await context.newPage();
  const coverRequests=[];
  // Snapshot the parsed shell immediately before the head bootstrap's
  // interactive handler can adopt it. Leaving a node connected avoids a
  // second style/paint pass and keeps its existing links in place.
  await page.addInitScript(()=>{
    const html = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    window.komiStandaloneHeroParses = 0;
    Object.defineProperty(Element.prototype, 'innerHTML', {...html, set(value) {
      if (this.localName === 'template' && /^<section class="komi-home-hero"/.test(String(value)))
        window.komiStandaloneHeroParses++;
      html.set.call(this, value);
    }});
    document.addEventListener('readystatechange',()=>{
      if(document.readyState!=='interactive')return;
      const root=document.querySelector('#mainContainer > .komi-static-storefront');
      window.komiTestFirstShell={root,filters:root?.querySelector('#komiHomeFilters'),
        shelf:root?.querySelector('#home-recommendations'),
        hero:document.querySelector('template.komi-boot-real-hero')?.content.firstElementChild};
    });
  });

  // Block unrelated external work (calendar, ads, fonts) in this fixture.
  // Use the production SDK file locally when the runner cannot reach jsDelivr.
  await page.route('https://**/*',route=>route.abort());
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0',route=>
    process.env.KOMI_TEST_SUPABASE_SDK
      ? route.fulfill({path:process.env.KOMI_TEST_SUPABASE_SDK,contentType:'application/javascript'})
      : route.continue());
  await page.route('https://cdn.example.org/**',route=>{
    coverRequests.push(route.request().url());
    return route.fulfill({status:200,contentType:'image/svg+xml',body:imageFixture});
  });
  // The daily lead is fixed for this regression, including the cached reload.
  await page.clock.setFixedTime(new Date('2026-11-25T12:00:00Z'));
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const first=Array.from({length:48},(_,i)=>make(i+1,2007,7));
  let second=[...Array.from({length:9},(_,i)=>make(i+49,2026,8+i/10)),
    ...Array.from({length:300},(_,i)=>make(i+100,2007,7)),
    {...make(58,2027,0),data:{...make(58,2027,0).data,episodeCount:0}},
    ...curatedIds.map((id,i)=>make(Number(id),2026,9.1+i/100))]
    .sort((a,b)=>a.shikimori_id-b.shikimori_id);
  Object.assign(second.find(row=>row.shikimori_id===49).data,{
    syncStatus:'synced',lastEpisodeAddedAt:'2026-11-24T22:00:00Z',
    lastEpisodeNumber:7,lastEpisodeSeason:2
  });
  let firstSeen;
  const firstFetched=new Promise(resolve=>firstSeen=resolve);
  let releaseSecond;
  let secondFetched=new Promise(resolve=>releaseSecond=resolve);
  let secondSeen;
  let secondRequested=new Promise(resolve=>secondSeen=resolve);
  const appMainUrl=/\/app-main\.js(?:\?|$)/;
  let appMain=deferred();
  let closing=false;
  // Match the versioned filename in source and minified deployments alike.
  // A held deferred script must not prevent the head boot from painting a hero.
  await page.route(appMainUrl,async route=>{
    const held=appMain;
    await held.promise;
    try{await route.continue();}
    catch(error){if(!closing&&!route.request().failure())throw error;}
  });
  // Hold the first banner to prove that app startup and decode cannot hide the SSR Hero.
  const firstArtwork=deferred();
  await page.route('**/assets/hero/daily/*.webp',async route=>{
    await firstArtwork.promise;
    await route.fulfill({status:200,contentType:'image/svg+xml',body:imageFixture});
  });
  await page.route('**/rest/v1/komi_catalog_cards*',async route=>{
    const url=new URL(route.request().url());
    const cursor=url.searchParams.get('shikimori_id')||'';
    if(cursor==='gt.0'){
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(first)});
      firstSeen();
      return;
    }
    if(cursor==='gt.48'){
      secondSeen();
      await secondFetched;
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(second)});
      return;
    }
    // The optimized loader continues scanning until an empty page, even when
    // PostgREST caps a requested 1000-row page. Keep this fixture isolated
    // from the real Supabase catalog after our synthetic rows.
    await route.fulfill({status:200,contentType:'application/json',body:'[]'});
  });
  const activeHero=page.locator('#mainContainer .komi-home-hero .hero-slide.active');
  // CSS filters operate on the whole rendered subtree, not just the node
  // where the image sits. A filter:none override on img cannot fix that.
  const assertColorArtwork=async(locator,label)=>{
    const applied=await locator.evaluate(image=>{
      const grayscale=[];
      for(let node=image;node;node=node.parentElement) {
        const filter=getComputedStyle(node).filter;
        if(/grayscale\(/i.test(filter)) grayscale.push(node.tagName+': '+filter);
      }
      return grayscale;
    });
    assert.deepEqual(applied,[],label+' must retain the source colors');
  };
  const readActiveHero=async()=>{
    await activeHero.waitFor({timeout:10000});
    await page.waitForFunction(()=>{
      const image=document.querySelector('#mainContainer .komi-home-hero .hero-slide.active .komi-hub-hero-art');
      return image?.complete&&image.naturalWidth>=2;
    },null,{timeout:10000});
    return activeHero.evaluate(async slide=>{
      const image=slide.querySelector('.komi-hub-hero-art');
      await image.decode();
      return {id:slide.dataset.komiAnimeId,title:slide.querySelector('.komi-hub-title-text').textContent.trim(),
        image:image.currentSrc,link:(slide.querySelector('.komi-hub-play') || slide.querySelector('.komi-hub-info')).getAttribute('href')};
    });
  };
  const assertDailyPair=(frame,title)=>{
    assert.equal(frame.id,dailyLead,'The daily lead must survive partial and complete catalog loads');
    assert.equal(frame.title,title,'The title must hydrate from the matching catalog row');
    assert.equal(frame.image,dailyArtwork,'The decoded artwork must match the daily lead');
    assert.equal(frame.link,'/anime/'+dailyLead,'The details link must match the title and artwork when playback is unconfirmed');
  };
  const assertFooterBelowFirstViewport=async label=>{
    const original=page.viewportSize();
    try{
      for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
        await page.setViewportSize(viewport);
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const footer=await page.locator('body > .komi-public-footer').evaluate(node=>{
          const rect=node.getBoundingClientRect(),style=getComputedStyle(node);
          // A sticky header can leave a scroll offset after a viewport resize.
          // Measure its position in the document, not the scrolled viewport.
          return {top:rect.top+scrollY,height:rect.height,viewport:innerHeight,
            visible:!node.hidden&&style.display!=='none'&&style.visibility!=='hidden',
            links:[...node.querySelectorAll('a')].map(link=>link.getAttribute('href'))};
        });
        assert.ok(footer.visible&&footer.height>0,label+': the native public footer must remain available');
        assert.ok(footer.top>=footer.viewport-1,
          label+': public footer must stay below the first '+viewport.width+'px viewport while app-main is held');
        assert.deepEqual(footer.links,['/','/catalog','/schedule','/#mine','/collection','/shop','/premium.html','/about','/contacts','/partners','/security','/copyright','https://www.tiktok.com/@komi_animeofficial','https://t.me/+X9yUQPEBldo2MzNi']);
      }
    }finally{await page.setViewportSize(original);}
  };
  const captureBootPreview=async label=>{
    const boot=page.locator('#mainContainer .komi-home-discovery[data-komi-boot-preview]');
    await boot.waitFor({state:'visible',timeout:10000});
    await page.waitForFunction(()=>window.KomiHeroDaily?.firstImage?.ready===true);
    const state=await boot.evaluate(preview=>{
      const first=window.KomiHeroDaily?.firstImage;
      const image=preview.querySelector('.hero-slide.active .komi-hub-hero-art');
      const watch=preview.querySelector('.hero-slide.active .komi-hub-play') || preview.querySelector('.hero-slide.active .komi-hub-info');
      const buttons=[...preview.querySelectorAll('.komi-home-hero button')];
      const parsed=window.komiTestFirstShell;
      const retainedShell=parsed?.root===preview&&parsed.filters?.isConnected&&
        parsed.filters.parentElement===preview&&parsed.shelf?.isConnected&&
        parsed.shelf.parentElement===preview&&parsed.hero===preview.querySelector('.komi-home-hero');
      return {retainedShell,appStarted:typeof window.render==='function',readyState:document.readyState,
        id:first?.id,src:first?.src,ready:first?.ready,
        hasPromise:typeof first?.promise?.then==='function',sameImage:first?.image===image,
        decoded:!!image?.complete&&image.naturalWidth>=2,
        nativeWatch:watch?.tagName==='A'&&!watch.closest('[inert]')&&
          watch.getAttribute('aria-disabled')!=='true'&&!watch.hasAttribute('disabled'),
        buttons:buttons.length,allDisabled:buttons.every(button=>button.disabled)};
    });
    assert.equal(state.retainedShell,true,label+': the bootstrap must adopt the original shell, shelves and hero');
    assert.equal(state.appStarted,false,label+': the preview must render before app-main executes');
    assert.equal(state.readyState,'interactive',label+': the held deferred app must still block DOMContentLoaded');
    assert.equal(state.id,dailyLead);
    assert.equal(state.src,dailyArtworkPath);
    assert.equal(state.ready,true,label+': the shared first image must have finished decoding');
    assert.equal(state.hasPromise,true);
    assert.equal(state.sameImage,true,label+': the decoded boot image must be the visible DOM node');
    assert.equal(state.decoded,true);
    assert.equal(state.nativeWatch,true,label+': the watch link must work before JavaScript handlers exist');
    assert.ok(state.buttons>0,'The preview must retain its pending JavaScript controls');
    assert.equal(state.allDisabled,true,label+': JavaScript-only hero controls must wait for hydration');
    await assertFooterBelowFirstViewport(label);
    const frame=await readActiveHero();
    assertDailyPair(frame,dailySeedTitle);
    const image=await activeHero.locator('.komi-hub-hero-art').elementHandle();
    assert.ok(image,'The early lead image must be retained for identity checks');
    await assertColorArtwork(image,label+' hero');
    return {frame,image};
  };
  const assertAdoptedImage=async(image,label)=>{
    await page.waitForFunction(()=>{
      const home=document.querySelector('#mainContainer .komi-home-discovery');
      const controls=[...(home?.querySelectorAll('.komi-home-hero button:not([data-komi-hero-toggle])')||[])];
      // Reduced motion intentionally disables Pause, but manual navigation and
      // list actions must become available after their real owners initialize.
      return home&&!home.hasAttribute('data-komi-boot-preview')&&controls.length>0&&
        controls.every(button=>!button.disabled);
    },null,{timeout:10000});
    const retained=await page.evaluate(original=>{
      const image=document.querySelector('#mainContainer .komi-home-hero .hero-slide.active .komi-hub-hero-art');
      return {same:original===image,connected:original.isConnected,
        shared:window.KomiHeroDaily.firstImage.image===original};
    },image);
    assert.deepEqual(retained,{same:true,connected:true,shared:true},
      label+': hydration must adopt the decoded lead image, not replace it with an identical URL');
  };
  const openWithAppHeld=async reload=>{
    await Promise.all([
      page.waitForRequest(appMainUrl,{timeout:10000}),
      reload?page.reload({waitUntil:'commit',timeout:45000}):page.goto(base,{waitUntil:'commit',timeout:45000})
    ]);
  };
  try{
    await openWithAppHeld(false);
    await activeHero.waitFor({state:'visible',timeout:10000});
    const pendingArtwork=await activeHero.locator('.komi-hub-hero-art').evaluate(img=>({
      same:window.komiTestFirstShell.hero.contains(img), opacity:getComputedStyle(img).opacity,
      visible:getComputedStyle(img).visibility, pixels:img.naturalWidth
    }));
    assert.deepEqual(pendingArtwork,{same:true,opacity:'1',visible:'visible',pixels:0},
      'The SSR image must remain mounted and ready to paint before its response arrives');
    firstArtwork.resolve();
    const coldBoot=await captureBootPreview('Cold load');
    appMain.resolve();
    await page.waitForLoadState('domcontentloaded',{timeout:45000});
    await firstFetched;
    await Promise.race([secondRequested,new Promise((_,reject)=>
      setTimeout(()=>reject(new Error('Second catalog page not requested')),5000))]);
    // The neutral boot gives way to the decoded daily seed, never a temporary
    // selection from the first 48 IDs. Catalog hydration updates the same IDs.
    const seedFrame=await readActiveHero();
    const preview=await page.evaluate(()=>{
      const ids=[...document.querySelectorAll('#mainContainer .komi-home-hero .hero-slide[data-komi-anime-id]')].map(el=>String(el.dataset.komiAnimeId));
      const seedTitle=window.KomiHomeSeed.find(a=>String(a.id)===window.KomiHeroDaily.first)?.title;
      return {ids,seedTitle,ready:komiHomeCatalogReady,
        slides:document.querySelectorAll('#mainContainer .komi-home-hero .hero-slide').length};
    });
    assert.deepEqual(preview.ids,curatedIds,'The public seed must retain the daily curated order');
    assert.equal(preview.slides,5,'The editorial carousel shows five daily titles with no promo slot');
    assert.ok(preview.seedTitle,'The daily lead must have a bundled seed title');
    assert.equal(preview.ready,false,'The first 48 records must not be marked as complete');
    assertDailyPair(seedFrame,preview.seedTitle);
    assert.doesNotMatch(seedFrame.title,/^First paint /);
    await assertAdoptedImage(coldBoot.image,'Cold partial catalog');
    assert.equal(await page.locator('.komi-home-popular a.komi-seo-card').count(),7,
      'Keep the SSR cards through a partial cold catalog without ranking the incomplete data');
    assert.equal(await page.locator('#mainContainer [data-komi-public-placeholder]').count(),0);
    const pendingRelease=page.locator('.komi-home-updated[data-komi-fresh-placeholder]');
    await pendingRelease.waitFor();
    assert.equal(await pendingRelease.locator('.komi-home-release-card').count(),0,'A partial cold catalog never claims fresh releases');
    assert.equal(await pendingRelease.getByRole('link',{name:'Календарь серий'}).getAttribute('href'),'/schedule');
    const reservedRailHeight=await pendingRelease.locator('.komi-home-release-rail').evaluate(n=>n.getBoundingClientRect().height);
    const winter=page.locator('#winter-picks');
    await winter.waitFor();
    const winterPosition=await winter.evaluate(async shelf=>{
      // Simulate an engine without native scroll anchoring and ensure that the
      // early, abbreviated page still has enough space for this scroll point.
      document.documentElement.style.overflowAnchor='none';
      const spacer=document.createElement('div');
      spacer.id='home-scroll-fixture';spacer.style.height='800px';
      document.body.append(spacer);
      const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      window.scrollTo(0,scrollY+shelf.getBoundingClientRect().top-65);
      await nextFrame();await nextFrame();
      window.__originalWinterShelf=shelf;
      return shelf.getBoundingClientRect().top;
    });
    assert.ok(winterPosition>=0&&winterPosition<100);
    releaseSecond();
    await page.waitForFunction(lead=>komiHomeCatalogReady&&
      document.querySelector('#mainContainer .komi-home-hero .hero-slide.active .komi-hub-title-text')?.textContent.trim()==='First paint '+lead,
    dailyLead,{timeout:20000});
    const release=page.locator('.komi-home-updated:not([data-komi-fresh-placeholder])');
    await release.waitFor();
    await assertColorArtwork(release.locator('.komi-home-release-poster').first(),'Fresh release poster');
    const liveRailHeight=await release.locator('#home-recent-rail').evaluate(n=>n.getBoundingClientRect().height);
    assert.ok(Math.abs(liveRailHeight-reservedRailHeight)<=2,JSON.stringify({reservedRailHeight,liveRailHeight}));
    assert.equal(await release.locator('a.komi-discovery-card').first().getAttribute('href'),'/anime/49');
    assert.equal(await release.locator('[data-stream-episode-href]').first().getAttribute('data-stream-episode-href'),'/anime/49?season=2&episode=7#player');
    assert.equal(await release.evaluate(node=>getComputedStyle(node).contentVisibility),'visible');
    assert.deepEqual(await page.locator('.komi-home-storefront').evaluate(home=>{
      const kinds=['komi-home-hero','komi-home-continue','komi-home-updated','komi-home-winter',
        'komi-home-popular','komi-home-genres-section'];
      return [...home.children].map(node=>kinds.find(kind=>node.classList.contains(kind))).filter(Boolean);
    }),['komi-home-hero','komi-home-genres-section','komi-home-updated','komi-home-winter','komi-home-popular']);
    const winterStable=await winter.evaluate(shelf=>({
      same:shelf===window.__originalWinterShelf,top:shelf.getBoundingClientRect().top,overflow:document.documentElement.scrollWidth>innerWidth
    }));
    assert.equal(winterStable.same,true,'Hydration should retain the winter DOM node');
    assert.ok(Math.abs(winterStable.top-winterPosition)<=2,'Late releases must not move a visible winter shelf: '+JSON.stringify({winterPosition,winterStable}));
    assert.equal(winterStable.overflow,false,'The promoted release rail fits without page-level overflow');
    await page.evaluate(()=>{
      document.getElementById('home-scroll-fixture').remove();
      document.documentElement.style.removeProperty('overflow-anchor');
      window.scrollTo(0,0);
    });
    const finalFrame=await readActiveHero();
    const rail=page.locator('.komi-home-popular .komi-home-rail');
    const readFeatured=()=>rail.evaluate(el=>[...(el.querySelector('template')?.content || el)
      .querySelectorAll('.komi-discovery-card')].map(a=>a.getAttribute('href')));
    await rail.waitFor();
    const finalRecommendations=await readFeatured();
    assert.ok(finalRecommendations.length>=7);
    assert.ok(finalRecommendations.every(href=>!href.endsWith('/70001')));
    const assertDisjointHomeRails=async()=>{
      const shelves=await page.evaluate(()=>['home-recent-rail','home-recommendations-rail','home-current-year-rail'].map(id=>{
        const rail=document.getElementById(id);
        if(!rail) return [];
        return [...(rail.querySelector('template')?.content||rail).querySelectorAll('a.komi-discovery-card,a.komi-home-release-card')]
          .map(a=>a.getAttribute('href')?.match(/^\/anime\/(\d+)/)?.[1]).filter(Boolean);
      }));
      const all=shelves.flat();
      assert.ok(shelves[0].length&&shelves[1].length,'Fresh and recommended titles must be present');
      assert.equal(new Set(all).size,all.length,'Home rails must have disjoint anime IDs: '+JSON.stringify(shelves));
    };
    await assertDisjointHomeRails();
    assertDailyPair(finalFrame,'First paint '+dailyLead);
    await assertAdoptedImage(coldBoot.image,'Cold complete catalog');
    await coldBoot.image.dispose();

    await page.waitForFunction(ids=>{try{
      const items=JSON.parse(localStorage.getItem(window.KomiHomeSnapshot.KEY)||'null')?.items;
      return ids.every(id=>items?.some(a=>a.id===id&&a.title==='First paint '+id));
    }catch{return false}},curatedIds,{timeout:20000});
    const completeSize=first.length+second.length;
    await page.waitForFunction(async n=>(await window.KomiPublicCatalogCache.read())?.length===n,
      completeSize,{timeout:15000,polling:250});
    const rollback=await page.evaluate(async ()=>{
      const cache=window.KomiPublicCatalogCache;
      const before=await cache.read();
      const cards=[...before.slice(0,257),{title:'invalid second chunk row'}];
      cards[0]={...cards[0],title:'aborted first chunk update'};
      const written=await cache.write(cards);
      const after=await cache.read();
      return {written,unchanged:JSON.stringify(before)===JSON.stringify(after)};
    });
    assert.deepEqual(rollback,{written:false,unchanged:true},
      'Invalid second chunk must atomically roll back the already written first chunk');
    // The public snapshot is now cached; keep the same finished hero visible
    // during the next refresh, even while the first 48 IDs are fetched again.
    secondFetched=new Promise(resolve=>releaseSecond=resolve);
    secondRequested=new Promise(resolve=>secondSeen=resolve);
    second=[...second,{...make(70001,2026,10),data:{
      ...make(70001,2026,10).data,lastEpisodeAddedAt:'2026-11-24T21:00:00Z'
    }}];
    appMain=deferred();
    await openWithAppHeld(true);
    const cachedBoot=await captureBootPreview('Cached reload');
    const warmBootCards=page.locator('#mainContainer .komi-home-discovery a.komi-seo-card');
    assert.equal(await warmBootCards.count(),12,'The prepared hero must not discard rendered public cards while app-main is delayed');
    assert.equal(await page.locator('#mainContainer .komi-catalog-skeleton-card, #mainContainer [data-komi-public-placeholder]').count(),0);
    assert.deepEqual(cachedBoot.frame,coldBoot.frame,'Boot must choose the same daily seed before either app load');
    appMain.resolve();
    await page.waitForLoadState('domcontentloaded',{timeout:45000});
    await secondRequested;
    await page.waitForFunction(lead=>
      document.querySelector('#mainContainer .komi-home-hero .hero-slide.active .komi-hub-title-text')?.textContent.trim()==='First paint '+lead,
    dailyLead,{timeout:10000});
    const cachedFrame=await readActiveHero();
    assertDailyPair(cachedFrame,'First paint '+dailyLead);
    assert.deepEqual(cachedFrame,finalFrame,'A returning visitor must retain the fully hydrated daily frame');
    await assertDisjointHomeRails();
    await assertAdoptedImage(cachedBoot.image,'Cached partial refresh');
    await rail.scrollIntoViewIfNeeded();
    const featuredCover=rail.locator('.komi-discovery-card img').first();
    await featuredCover.waitFor();
    await assertColorArtwork(featuredCover,'Recommendation poster');
    const rating=rail.locator('.komi-discovery-copy .komi-a11y-text').first();
    assert.equal(await rating.evaluate(node=>node.offsetParent===node.parentElement),true,
      'The accessible rating must be positioned inside its own card');
    const railLayout=await rail.evaluate(el=>{
      const railRight=el.getBoundingClientRect().right;
      return {
        cardsScrollable:el.scrollWidth>el.clientWidth,
        pageScrollable:document.documentElement.scrollWidth>innerWidth+2,
        lastFits:el.lastElementChild.getBoundingClientRect().right<=railRight+1
      };
    });
    assert.equal(railLayout.pageScrollable,false,'Recommendations must not widen the page');
    if(width<1440) assert.equal(railLayout.cardsScrollable,true,'Recommendations scroll within the narrower rail');
    else assert.ok(railLayout.cardsScrollable||railLayout.lastFits,'Wide rails may show every card without scrolling');
    await featuredCover.evaluate(async img=>{await img.decode();});
    const firstCoverUrl=await featuredCover.getAttribute('src');
    const requestsBefore=coverRequests.filter(url=>url===firstCoverUrl).length;
    assert.equal(firstCoverUrl.startsWith('https://cdn.example.org/'),true);
    assert.ok(requestsBefore>=1);
    const cachedRecommendations=await readFeatured();
    assert.ok(cachedRecommendations.length>=7 && !cachedRecommendations.includes('/anime/70001'));
    const cachedCover=await featuredCover.elementHandle();
    assert.ok(cachedCover);
    // Wait for the full IndexedDB catalog while live page two stays held:
    // the localStorage first paint sample alone cannot provide every row.
    await page.waitForFunction(n=>komiHomeCatalogReady&&animeList.length===n,
      completeSize,{timeout:10000});
    assert.ok(await page.evaluate(()=>animeList.some(item=>item.id==='399')));
    // Awaiting secondRequested while secondFetched remains unresolved proves
    // the background refresh still cannot have supplied the full list.
    releaseSecond();
    await page.waitForFunction(()=>komiHomeCatalogReady&&!komiCatalogLoadPending,null,{timeout:20000});
    assert.deepEqual(await readActiveHero(),finalFrame);
    await assertAdoptedImage(cachedBoot.image,'Cached complete refresh');
    assert.equal(await page.evaluate(()=>animeList.some(item=>item.id==='70001')),true,
      'The new top-scoring title did reach the live catalogue');
    assert.deepEqual(await readFeatured(),cachedRecommendations,
      'Refreshing the catalogue must not change an already shown recommendation shelf');
    assert.equal(await featuredCover.evaluate((img,old)=>img===old && old.isConnected,cachedCover),true,
      'The visible recommendation picture must remain the same node');
    assert.equal(coverRequests.filter(url=>url===firstCoverUrl).length,requestsBefore,
      'The already visible cover must not re-request its URL during refresh');
    await cachedCover.dispose();
    await cachedBoot.image.dispose();

    // The tab-stop surface must stay transparent; only the thin marker
    // is painted. Check manual selection and controls on wide/narrow layouts.
    await page.evaluate(()=>window.scrollTo(0,0));
    const originalViewport=page.viewportSize();
    const heroDots=page.locator('#heroSlider .hero-dot');
    async function assertMarker(index) {
      const dot=heroDots.nth(index);
      await page.waitForFunction(i=>document.querySelectorAll('#heroSlider .hero-dot')[i]
        ?.getAttribute('aria-pressed')==='true',index);
      const paint=await dot.evaluate(el=>{
        const marker=getComputedStyle(el.querySelector('.komi-hero-track'));
        const meter=getComputedStyle(el.querySelector('.komi-hero-meter'));
        return {hitTarget:getComputedStyle(el).backgroundColor,height:marker.height,
          fill:marker.backgroundColor,progress:meter.backgroundColor};
      });
      assert.equal(paint.hitTarget,'rgba(0, 0, 0, 0)','The active hit target must not become a solid circle');
      assert.equal(paint.height,'2px');
      assert.equal(paint.fill,'rgba(255, 255, 255, 0.2)');
      assert.equal(paint.progress,'rgb(255, 255, 255)','The active progress bar is white');
      assert.equal(await page.locator('#heroSlider .hero-dot[aria-pressed="true"]').count(),1);
      assert.equal(await dot.getAttribute('aria-label'),'Показать слайд '+(index+1));
      const counter=String(index+1).padStart(2,'0')+' / '+String(await heroDots.count()).padStart(2,'0');
      assert.equal(await page.locator('#heroSlider [data-komi-hero-counter]').innerText(),counter);
    }
    for(const size of [{width:1280,height:800},{width:390,height:844}]){
      await page.setViewportSize(size);
      await heroDots.nth(1).click();
      await assertMarker(1);
      await page.locator('#heroSlider .hero-arrow-prev').click();
      await assertMarker(0);
    }
    await page.keyboard.press('Tab');
    await heroDots.first().focus();
    assert.equal(await heroDots.first().evaluate(el=>el.matches(':focus-visible')),true);
    assert.equal(await heroDots.first().evaluate(el=>getComputedStyle(el).outlineColor),'rgb(250, 250, 250)');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await assertMarker(0);
    await page.evaluate(()=>document.documentElement.classList.remove('komi-winter'));
    await assertMarker(0);
    await page.evaluate(()=>document.documentElement.classList.add('komi-winter'));
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize(originalViewport);

    // Exercise the pre-app anchor itself after the retention assertions. A
    // deterministic local destination proves native navigation without opening
    // a live provider or relying on an SPA handler that is deliberately held.
    assert.equal(await page.evaluate(()=>window.komiStandaloneHeroParses),0,
      'Home hydration must not parse a second standalone Hero template');
    const watchPath='/anime/'+dailyLead;
    await page.route(url=>url.pathname===watchPath,route=>route.fulfill({
      status:200,contentType:'text/html',body:'<!doctype html><title>Native watch fixture</title><h1>Native watch navigation</h1>'
    }));
    await page.evaluate(()=>window.scrollTo(0,0));
    appMain=deferred();
    await openWithAppHeld(true);
    const nativeBoot=await captureBootPreview('Native details');
    await nativeBoot.image.dispose();
    await Promise.all([
      page.waitForURL(url=>url.pathname===watchPath&&!url.hash,{waitUntil:'domcontentloaded',timeout:10000}),
      activeHero.locator('.komi-hub-play,.komi-hub-info').first().click()
    ]);
    assert.equal(await page.locator('h1').textContent(),'Native watch navigation');
    assert.equal(errors.length,0,'No page exceptions: '+errors.join('; '));
    console.log('PASS '+width+'px early, cold and cached reload: daily title/art/details route paired, decoded image node retained, native details link works before app-main, public footer stays below desktop/mobile first viewport');
  }finally{closing=true;appMain.resolve();releaseSecond();await context.close();await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
