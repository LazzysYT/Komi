/* Preserve owner-only resume state and keep the first public rail in place. */
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.KOMI_TEST_URL||'http://127.0.0.1:8765/';
const UID='00000000-0000-4000-8000-000000000001';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROME||undefined});
 const context=await browser.newContext({viewport:{width:375,height:850}});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const origin=new URL(base).origin;
 await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 try{
  await page.goto(base,{waitUntil:'domcontentloaded',timeout:45000});
  await page.waitForFunction(()=>typeof window.KomiResumeCache?.write==='function' &&
    typeof render==='function' && typeof window.KomiHomeDiscovery?.recentProgress==='function' &&
    typeof initialCatalogPromise!=='undefined',null,{timeout:20000});
  // The accounts below are synthetic; do not depend on a CDN client or real catalog.
  await page.evaluate(async()=>{await initialCatalogPromise;});
  const shelf=page.locator('.komi-journey-resume');
  assert.equal(await shelf.count(),0,'Never render an anonymous resume rail');
  const movement=await page.evaluate(uid=>{
    const make=id=>({
      id:String(id),title:'Saved episode '+id,
      poster:'https://images.example.org/'+id+'.jpg',
      screenshots:[],genres:['Экшен'],year:'2026',shikiRating:8,
      type:'Сериал',episodeCount:12,episodes:[],syncStatus:'synced',
      lastEpisodeAddedAt:new Date().toISOString(),lastEpisodeNumber:id+1
    });
    const full=[1,2,3,4,5,6].map(make);
    currentUser={username:'fixtureOwner',authUserId:uid};
    komiSessionResolved=true;
    animeList=full;
    komiHomeCatalogReady=true;
    komiHomePreviewCatalog=null;
    komiEpisodeProgress={};
    komiResumeReadyUid=uid;
    render();
    const landmarks=()=>['.komi-home-hero','.komi-home-genres-section'].map(selector=>
      document.querySelector(selector)?.getBoundingClientRect().top ?? null);
    const before=landmarks();
    komiEpisodeProgress=Object.fromEntries(full.map(a=>[
       'fixtureOwner_'+a.id,
       {season:1,index:0,time:22,duration:Number(a.id)===1?0:90,updated:10000+Number(a.id)}
    ]));
    komiResumeReadyUid=uid;
    komiStoreReadyResume();
    render();
    return {before,after:landmarks()};
  },UID);
  assert.ok(movement.before.every(Number.isFinite));
  assert.deepEqual(movement.after,movement.before,'A ready resume rail must not shift the public content above it');
  await shelf.waitFor({state:'attached'});
  assert.equal(await shelf.locator('.komi-journey-resume-card').count(),6);
  const positions=await shelf.evaluate(node=>({
    top:node.getBoundingClientRect().top, viewport:innerHeight,
    afterPublic:!!(document.querySelector('.komi-home-genres-section')?.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
  }));
  assert.ok(positions.afterPublic && positions.top>0 && await shelf.evaluate(node=>!!(node.compareDocumentPosition(document.querySelector('.komi-home-popular')) & Node.DOCUMENT_POSITION_FOLLOWING)),JSON.stringify(positions));
  const readProgress=()=>page.evaluate(()=>window.KomiHomeDiscovery.recentProgress({
    currentUser,progress:komiEpisodeProgress,resumePreview:komiResumePreview,
    resumeReady:komiHomeCatalogReady&&komiResumeReadyUid===currentUser.authUserId
  },animeList).map(x=>x.anime.title));
  const baseline=await readProgress();
  assert.equal(await shelf.count(),1,'Home shows verified owner progress once');
  assert.deepEqual(baseline,[
    'Saved episode 6','Saved episode 5','Saved episode 4',
    'Saved episode 3','Saved episode 2','Saved episode 1'
  ]);
  const rail=page.locator('#home-resume-rail');
  const unknown=rail.getByRole('button',{name:/Saved episode 1/});
  assert.equal(await unknown.locator('progress').count(),0,'Unknown length must not show fictitious completion');
  assert.match(await unknown.textContent(),/0:22/);
  const recent=page.locator('#home-recent-rail');
  const metrics=async()=>page.evaluate(()=>{
    const resume=document.querySelector('#home-resume-rail');
    const article=resume.querySelector('.komi-journey-resume-card');
    const cover=document.querySelector('#home-recent-rail .komi-home-release-cover');
    return {pageWidth:document.documentElement.scrollWidth,viewport:innerWidth,
      scrollbar:getComputedStyle(resume).scrollbarWidth,
      overflow:resume.scrollWidth-resume.clientWidth,cardHeight:article.offsetHeight,
      artRatio:cover.offsetWidth/cover.offsetHeight,fit:getComputedStyle(cover.querySelector('img')).objectFit};
  });
  for(const width of [320,375,390,768,1440]){
    await page.setViewportSize({width,height:900});
    await recent.scrollIntoViewIfNeeded();
    const m=await metrics();
    assert.ok(m.pageWidth<=m.viewport && m.overflow>0 && m.cardHeight===70,JSON.stringify(m));
    assert.equal(m.scrollbar,'none');
    assert.ok(m.artRatio>1.72&&m.artRatio<1.84,JSON.stringify(m));
    assert.equal(m.fit,'cover');
    assert.match(await recent.locator('.komi-release-watch').first().getAttribute('href'),/episode=\d+#player$/);
  }
  const next=shelf.getByRole('button',{name:'Листать вперёд'});
  await next.click();
  await page.waitForFunction(()=>document.querySelector('#home-resume-rail').scrollLeft>16);
  if(process.env.KOMI_RAIL_SCREENSHOT) await shelf.screenshot({path:process.env.KOMI_RAIL_SCREENSHOT});
  await page.setViewportSize({width:375,height:850});
  const widget=page.locator('#komiHomeHeroResume');
  assert.equal(await widget.isVisible(),false,'No private Hero card on mobile');
  await page.evaluate(()=>{window.fixtureActiveHeroImage=document.querySelector('#heroSlider .hero-slide.active img');});
  await page.setViewportSize({width:1440,height:900});
  await widget.getByText('Saved episode 6').waitFor();
  assert.equal(await widget.locator('progress').getAttribute('value'),'24');
  assert.equal(await widget.getByRole('button').getAttribute('data-komi-onclick'),"resumeKomiAnime('6')");
  assert.equal(await page.evaluate(()=>window.fixtureActiveHeroImage === document.querySelector('#heroSlider .hero-slide.active img')),
    true,'Revealing the Hero widget must not replace the active image');
  const position=await widget.evaluate(node=>({
    bottom:node.getBoundingClientRect().bottom,
    controls:document.querySelector('#heroSlider .komi-hub-carousel-controls').getBoundingClientRect().top
  }));
  assert.ok(position.bottom<position.controls,JSON.stringify(position));
  await page.locator('#komiHomePublicParty').evaluate(node=>{node.hidden=false;});
  assert.equal(await widget.isVisible(),false,'An open room takes precedence over the resume card');
  await page.locator('#komiHomePublicParty').evaluate(node=>{node.hidden=true;});
  assert.equal(await widget.isVisible(),true,'The resume card returns when the room disappears');
  await page.evaluate(uid=>{
    komiHomeCatalogReady=false;
    komiHomePreviewCatalog=animeList.slice(0,2);
    animeList=komiHomePreviewCatalog;
    komiResumeReadyUid=null;
    komiEpisodeProgress={fixtureOwner_1:{season:1,index:0,time:22,duration:90,updated:10001}};
    komiResumePreview=window.KomiResumeCache.read(uid);
    render();
  },UID);
  assert.deepEqual(await readProgress(),baseline,
    'Partial public catalog must not remove, insert or reorder saved progress');
  assert.equal(await shelf.locator('.komi-journey-resume-card').count(),6,'Warm owner cache retains all its progress cards');
  assert.equal(await widget.getByText('Saved episode 6').isVisible(),true,'Warm same-owner card survives hydration');
  await page.evaluate(()=>{
    currentUser={username:'fixtureOther',authUserId:'00000000-0000-4000-8000-000000000002'};
    komiResumePreview=window.KomiResumeCache.read(currentUser.authUserId);
    komiResumeReadyUid=null;
    render();
  });
  assert.deepEqual(await readProgress(),[],'Other account must not inherit saved progress');
  assert.equal(await shelf.count(),0,'Changing accounts must not restore the home rail');
  assert.equal(await widget.isVisible(),false,'Do not show account A on account B');
  assert.equal(errors.length,0,'Page errors: '+errors.join(';'));
  console.log('PASS owner-only resume survives hydration between the hero filters and public recommendations');
 } finally{await context.close();await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
