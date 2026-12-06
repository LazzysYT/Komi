'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base='https://komianime.online';
const out='browser-test-results';
fs.mkdirSync(out,{recursive:true});
const report=[];
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  for(const width of [320,375,768,1440]){
   const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
   const page=await context.newPage();
   page.setDefaultTimeout(20000);
   const errors=[],consoleErrors=[],externalErrors=[],blockedWrites=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('console',m=>{
    if(m.type()!=='error')return;
    const loc=m.location().url||'';
    let owner='';
    try{owner=new URL(loc).origin;}catch{}
    const message=m.text().replace(/https?:\/\/[^\s)]+/g,'[URL]').slice(0,400);
    (owner===base||!owner?consoleErrors:externalErrors).push(message);
   });
   // All accounts remain signed out. Block any potential write to the live
   // Supabase REST API; no test credentials or live records are seeded.
   await context.route('**/*.supabase.co/rest/v1/**',route=>{
    const method=route.request().method();
    const url=new URL(route.request().url());
    if(['GET','HEAD','OPTIONS'].includes(method))return route.continue();
    if(method==='POST'&&url.pathname.endsWith('/rpc/get_homepage_public_watch_party'))return route.continue();
    blockedWrites.push(method+' '+url.pathname);
    return route.fulfill({status:403,json:{message:'Read-only QA: mutation not sent'}});
   });
   try{
    const response=await page.goto(base+'/anime/5114',{waitUntil:'domcontentloaded',timeout:60000});
    assert.equal(response?.status(),200);
    assert.equal(new URL(page.url()).origin,base);
    assert.match(await page.locator('h1').innerText(),/Стальной алхимик/);
    assert.match(await response.text(),/komi-title-obsidian\.css\?v=20261206-bento-relations/);
    assert.equal(await page.locator('.komi-title-bento-cell').count(),10);
    const poster=page.locator('#komiSeoPoster');
    await poster.waitFor({state:'visible'});
    await page.waitForFunction(()=>{const img=document.getElementById('komiSeoPoster');return img?.complete&&img.naturalWidth>0;},null,{timeout:30000});
    const posterStyle=await poster.evaluate(el=>({aspect:getComputedStyle(el).aspectRatio,src:el.getAttribute('src'),filter:getComputedStyle(el).filter}));
    assert.equal(posterStyle.aspect,'2 / 3');assert.equal(posterStyle.filter,'none');
    const backdrop=page.locator('.komi-title-backdrop img');
    assert.match(await backdrop.evaluate(el=>getComputedStyle(el).filter),/grayscale\(1\) blur\(48px\)/);
    const current=page.locator('#komiSeoRelations [aria-current=page]');
    await current.waitFor({state:'attached'});
    assert.equal(await current.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(250, 250, 250)');
    assert.equal(await page.locator('#komiTitleListLink').isVisible(),true,'Guest list sign-in entry');
    assert.equal(await page.locator('#komiTitleStatus').isVisible(),false,'Guest must not see private saved status');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Title horizontal overflow');
    await page.screenshot({path:out+'/title-'+width+'.png',animations:'disabled'});
    console.log('PASS live title, Bento, poster, current franchise card and guest status at '+width+'px; poster '+(posterStyle.src==='/anime-artwork.svg'?'fallback':'real'));
    if(width===1440||width===375){
     const refreshed=await page.reload({waitUntil:'domcontentloaded',timeout:60000});
     assert.equal(refreshed?.status(),200);
     await page.locator('#komiTitleWatchAction').waitFor({state:'visible'});
     // Verify a known exact episode route and real player controls. No play
     // button, provider ad, party creation or account action is clicked.
     const exact=await page.goto(base+'/anime/5114?season=1&episode=2',{waitUntil:'domcontentloaded',timeout:60000});
     assert.equal(exact?.status(),200);
     const action=page.locator('#komiTitleWatchAction');
     assert.equal(await action.getAttribute('data-explicit-episode'),'1');
     await action.click();
     const heading=page.locator('#watchModal.active .komi-player-heading');
     await heading.waitFor({state:'visible',timeout:60000});
     assert.match(await heading.innerText(),/Серия 2\b/);
     const player=page.locator('#watchModal .player-wrapper');
     await player.waitFor({state:'visible'});
     assert.ok(await player.locator('iframe,video').count()>0,'No actual player element');
     assert.equal(await page.locator('#watchModal [data-watch-status]').count(),5);
     assert.equal(await page.locator('#watchModal [data-watch-status][aria-pressed="true"]').count(),0,'Guest cannot inherit a list status');
     const next=page.locator('#komiNextEpisode');
     assert.ok(await next.isEnabled(),'Next episode unavailable');
     await next.click();
     await page.waitForFunction(()=>/Серия 3\b/.test(document.querySelector('#watchModal.active .komi-player-heading')?.textContent||''),null,{timeout:45000});
     await player.waitFor({state:'visible'});
     assert.ok(await player.locator('iframe,video').count()>0,'Player disappeared after episode switch');
     await page.screenshot({path:out+'/player-'+width+'.png',animations:'disabled'});
     console.log('PASS live player exact episode 2, next episode 3, guest five-status controls at '+width+'px');
    }
    assert.deepEqual(errors,[],'Uncaught JavaScript errors');
    assert.deepEqual(consoleErrors,[],'First-party console errors');
    console.log('PASS no first-party console errors or uncaught JS exceptions; external console messages: '+externalErrors.length);
    report.push({width,status:'PASS',poster:posterStyle.src==='/anime-artwork.svg'?'fallback':'real',errors,consoleErrors,externalErrors,blockedWrites});
   }catch(e){
    report.push({width,status:'FAIL',error:e.message,errors,consoleErrors,externalErrors,blockedWrites});
    console.error('FAIL production title',width,e.message,JSON.stringify({errors,consoleErrors,externalErrors,blockedWrites}));
    process.exitCode=1;
    await page.screenshot({path:out+'/failure-'+width+'.png',animations:'disabled'}).catch(()=>{});
   }finally{await context.close();}
  }
 }finally{fs.writeFileSync(out+'/production-title-results.json',JSON.stringify(report,null,2));await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
