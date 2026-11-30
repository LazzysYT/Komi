'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
let chromium;
try{({chromium}=require('playwright'));}catch{}
const root=path.resolve(__dirname,'..');
const pageUrl='https://komi-fixture.example/watch';
const provider='https://kodikplayer.com/fixture';
const account='11111111-1111-4111-8111-111111111111';
const html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<div id="watchModal" class="active"><div id="watchModalContent"></div></div>';
const talkingFrame='<!doctype html><button id="controls" onclick="emit()">Fake provider signals</button><script>'+
 'function emit(){for(const key of ["ready","play","timeupdate","seeked","pause","ended"]) parent.postMessage({event:key,time:99},"https://komi-fixture.example");}</script>';
async function fixture(browser,width,base=root){
 const page=await browser.newPage({viewport:{width,height:800}});
 await page.clock.install();
 const errors=[];
 page.setDefaultTimeout(4500);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const url=route.request().url();
  if(url===pageUrl)return route.fulfill({contentType:'text/html',body:html});
  if(url.startsWith(provider))return route.fulfill({contentType:'text/html',body:talkingFrame});
  return route.abort();
 });
 await page.goto(pageUrl);
 await page.evaluate(uid=>{
  window.currentUser={authUserId:uid};
  window.calls=[];
  window.currentView='home';
  window._supabase={rpc:async(name,args)=>{
   calls.push({name,args,owner:currentUser?.authUserId});
   if(name==='komi_anicoin')return {data:{balance:4,seconds:10}};
   if(name==='komi_save_watch_session')return {data:true};
   throw Error('Unexpected RPC');
  }};
  window.external=(src,on=true)=>{
   const modal=document.getElementById('watchModal');
   modal.classList.toggle('active',on);
   const box=document.createElement('div');
   const iframe=document.createElement('iframe');
   iframe.src=src;
   box.className='player-box';
   box.append(iframe);
   document.getElementById('watchModalContent').replaceChildren(box);
  };
 },account);
 for(const file of ['komi-watch-stats.js','anicoin.js'])await page.addScriptTag({content:fs.readFileSync(path.join(base,file),'utf8')});
 await page.evaluate(url=>external(url),provider);
 await page.frameLocator('iframe').locator('#controls').waitFor();
 return {page,errors};
}
test('external iframe does not earn watch time or coins from focus, provider messages or elapsed time; native does',
 {skip:!chromium,timeout:30000},async()=>{
 const browser=await chromium.launch({executablePath:process.env.KOMI_CHROME||undefined,args:['--no-sandbox']});
 try{
  const baseline=process.env.KOMI_EMBED_BASELINE;
  if(baseline){
   const {page,errors}=await fixture(browser,390,baseline);
   await page.locator('[data-komi-coin-embed-start]').click();
   await page.clock.runFor(14000);
   const credits=await page.evaluate(()=>calls.filter(c=>c.name==='komi_anicoin'&&c.args.p_seconds>0));
   assert.ok(credits.length>0,'old manual timer credits untouched non-playing frame');
   assert.deepEqual(errors,[]);
   await page.close();
  }
  for(const width of [390,1440]){
   const {page,errors}=await fixture(browser,width);
   const note=page.locator('[data-komi-embed-coins]');
   await note.getByText(/Минуты и AniCoin здесь не начисляются/).waitFor();
   assert.equal(await note.locator('button').count(),0);
   assert.equal(await page.locator('[data-komi-coin-embed-start]').count(),0);
   await page.frameLocator('iframe').locator('#controls').click();
   await page.clock.runFor(18000);
   await page.evaluate(url=>{external(url+'-stale');external(url+'-new');},provider);
   assert.equal(await note.count(),1);
   await page.frameLocator('iframe').locator('#controls').click();
   await page.evaluate(()=>{currentUser={authUserId:'22222222-2222-4222-8222-222222222222'};});
   await page.clock.runFor(18000);
   assert.deepEqual(await page.evaluate(()=>calls),[]);
   await page.evaluate(()=>{
    const modal=document.getElementById('watchModal');
    modal.classList.remove('active');
   });
   await note.waitFor({state:'detached'});
   await page.evaluate(uid=>{
    currentUser={authUserId:uid};
    const modal=document.getElementById('watchModal');
    modal.classList.add('active');
    const video=document.createElement('video');
    video.id='animeVideoPlayer';
    Object.assign(video.dataset,{owner:uid,animeId:'33899',season:'1',episode:'0'});
    let playing=true, position=0, seeking=false;
    Object.defineProperties(video,{
     paused:{get:()=>!playing},seeking:{get:()=>seeking},
     currentTime:{get:()=>position},duration:{value:200}
    });
    const box=document.createElement('div');
    box.className='player-box';
    box.append(video);
    document.getElementById('watchModalContent').replaceChildren(box);
    KomiWatchStats.bind(video);
    video.dispatchEvent(new Event('playing'));
    window.advance=()=>{
     position+=1;
     video.dispatchEvent(new Event('timeupdate'));
    };
    window.hold=()=>{
     playing=false;video.dispatchEvent(new Event('pause'));
     seeking=true;video.dispatchEvent(new Event('seeking'));position+=100;
     seeking=false;video.dispatchEvent(new Event('seeked'));
     video.dispatchEvent(new Event('timeupdate'));
    };
   },account);
   for(let i=0;i<14;i++){
    await page.clock.runFor(1000);
    await page.evaluate(()=>advance());
   }
   await page.evaluate(async()=>{hold();await KomiWatchStats.flush();});
   const calls=await page.evaluate(()=>window.calls);
   const credits=calls.filter(c=>c.name==='komi_anicoin');
   const realTime=calls.filter(c=>c.name==='komi_save_watch_session');
   assert.equal(credits[0].args.p_seconds,0,'native opens a verified reward session');
   assert.ok(credits.slice(1).some(c=>c.args.p_seconds>=11 && c.args.p_seconds<=13));
   assert.equal(new Set(credits.map(c=>c.args.p_session)).size,1);
   assert.ok(realTime.some(c=>c.args.p_milliseconds>=13999 && c.args.p_milliseconds<=14001));
   assert.ok(calls.every(c=>c.owner===account));
   assert.equal(await note.count(),0);
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser.close();}
});
