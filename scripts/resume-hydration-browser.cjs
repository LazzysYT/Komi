/* Preserve account-scoped progress across hydration without rendering it on Home. */
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.env.KOMI_TEST_URL||'http://127.0.0.1:8765/';
const UID='00000000-0000-4000-8000-000000000001';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROME||undefined});
 const context=await browser.newContext({viewport:{width:1440,height:850}});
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
  await page.evaluate(uid=>{
    const make=id=>({
      id:String(id),title:'Saved episode '+id,
      poster:'https://images.example.org/'+id+'.jpg',
      screenshots:[],genres:['Экшен'],year:'2026',shikiRating:8,
      type:'Сериал',episodeCount:12,episodes:[]
    });
    const full=[1,2,3,4,5,6].map(make);
    currentUser={username:'fixtureOwner',authUserId:uid};
    komiSessionResolved=true;
    animeList=full;
    komiHomeCatalogReady=true;
    komiHomePreviewCatalog=null;
    komiEpisodeProgress=Object.fromEntries(full.map(a=>[
       'fixtureOwner_'+a.id,
       {season:1,index:0,time:22,duration:90,updated:10000+Number(a.id)}
    ]));
    komiResumeReadyUid=uid;
    komiStoreReadyResume();
    render();
  },UID);
  const shelf=page.locator('.komi-home-continue, .komi-progress-grid');
  const readProgress=()=>page.evaluate(()=>window.KomiHomeDiscovery.recentProgress({
    currentUser,progress:komiEpisodeProgress,resumePreview:komiResumePreview,
    resumeReady:komiHomeCatalogReady&&komiResumeReadyUid===currentUser.authUserId
  },animeList).map(x=>x.anime.title));
  const baseline=await readProgress();
  assert.equal(await shelf.count(),0,'Home must not show the resume rail for its owner');
  assert.deepEqual(baseline,[
    'Saved episode 6','Saved episode 5','Saved episode 4',
    'Saved episode 3','Saved episode 2','Saved episode 1'
  ]);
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
  assert.equal(await shelf.count(),0,'A warm cache must not restore the home rail');
  await page.evaluate(()=>{
    currentUser={username:'fixtureOther',authUserId:'00000000-0000-4000-8000-000000000002'};
    komiResumePreview=window.KomiResumeCache.read(currentUser.authUserId);
    komiResumeReadyUid=null;
    render();
  });
  assert.deepEqual(await readProgress(),[],'Other account must not inherit saved progress');
  assert.equal(await shelf.count(),0,'Changing accounts must not restore the home rail');
  assert.equal(errors.length,0,'Page errors: '+errors.join(';'));
  console.log('PASS progress survives hydration per account without a home resume rail');
 } finally{await context.close();await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
