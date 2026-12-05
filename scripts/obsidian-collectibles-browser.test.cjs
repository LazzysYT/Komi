'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.resolve(__dirname,'..'),origin='https://komi-obsidian-card.test';
const fixture='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/komi-collection.css"><link rel="stylesheet" href="/profile-studio.css"><link rel="stylesheet" href="/cards-obsidian.css"><main id="mainContainer"></main><section class="kcs-showcase" hidden></section><script src="/komi-collection.js"></script><script src="/komi-collector-showcase.js"></script></html>';
test('silver card treatment retains artwork and ownership, and tilts only with a mouse and permitted motion',{skip:!chromium,timeout:40000},async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
 try{
  for(const [width,hasTouch,reduced] of [[1440,false,false],[390,true,false],[1280,false,true]]){
   const p=await b.newPage({viewport:{width,height:820},hasTouch,reducedMotion:reduced?'reduce':'no-preference'});
   await p.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin)return r.abort();
    if(u.pathname==='/collection')return r.fulfill({contentType:'text/html',body:fixture});
    const f=path.resolve(root,u.pathname.slice(1));
    if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.abort();
    return r.fulfill({path:f});
   });
   await p.goto(origin+'/collection');
   await p.evaluate(()=>{
    window.currentView='collection';window.currentUser={authUserId:'qa-only'};
    window._supabase={
     auth:{getSession:async()=>({data:{session:{user:{id:'qa-only'}}}})},
     rpc:async(name,args)=>{
      if(name==='komi_collection_action')return {data:{owned:['kaneki','touka','uta','hide'],balance:0,price:50}};
      if(name==='komi_collection_showcase_read')return {data:['kaneki','touka','uta'].map(character_id=>({series_id:'ghoul',character_id}))};
      throw Error('Unexpected RPC '+name);
     }
    };
    KomiCollection.render(document.querySelector('main'));
    KomiCollectorShowcase.mount(document.querySelector('.kcs-showcase'),{client:_supabase,viewer:'qa-only',getViewer:()=>currentUser.authUserId,username:'Owner',isMe:true});
   });
   const cards=p.locator('.kc-grid .kc-card.kc-obsidian-card');
   await cards.first().waitFor();
   assert.equal(await cards.count(),4);
   const [common,rare,epic,legendary]=['common','rare','epic','legendary'].map(r=>cards.and(p.locator('.kc-tier-'+r)));
   const border=n=>n.evaluate(e=>getComputedStyle(e).borderTopColor);
   assert.equal(await border(common),'rgb(133, 133, 133)');
   assert.equal(await border(rare),'rgb(246, 246, 246)');
   assert.equal(await epic.evaluate(e=>getComputedStyle(e,'::after').borderTopStyle),'double');
   assert.match(await legendary.evaluate(e=>getComputedStyle(e,'::after').backgroundImage),/linear-gradient/);
   const locked=p.locator('.kc-grid .kc-locked').first();
   assert.equal(await locked.locator('.kc-card-glare').count(),0);
   assert.equal(await legendary.locator('img.kc-portrait').evaluate(i=>getComputedStyle(i).filter.includes('grayscale')),false);
   assert.equal(await p.locator('.kcs-tile').count(),3);
   assert.equal(await p.locator('.kcs-legendary .kcs-rarity').textContent(),'Легендарный');
   const tiles=[legendary,p.locator('.kcs-legendary')];
   for(const tile of tiles){
    await tile.scrollIntoViewIfNeeded();
    const r=await tile.boundingBox(),offset=[r.x+r.width*.74,r.y+r.height*.32];
    if(hasTouch){
     await tile.evaluate((e,[x,y])=>e.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'touch',clientX:x,clientY:y})),offset);
    }else await p.mouse.move(...offset);
    const shouldTilt=!hasTouch&&!reduced;
    if(shouldTilt){
     await tile.evaluate(e=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     assert.match(await tile.evaluate(e=>e.style.getPropertyValue('--kc-tilt-y')),/[1-9][.0-9]*deg$/);
     assert.match(await tile.evaluate(e=>getComputedStyle(e,'::after').animationName),/kc-chrome-shift/);
     await p.waitForFunction(el=>Number(getComputedStyle(el.querySelector('.kc-card-glare')).opacity)>.3,await tile.elementHandle());
    }else{
     assert.equal(await tile.evaluate(e=>e.style.getPropertyValue('--kc-tilt-y')),'');
     assert.equal(await tile.evaluate(e=>getComputedStyle(e,'::after').animationName),'none');
    }
    await p.mouse.move(1,1);
    assert.equal(await tile.evaluate(e=>e.style.getPropertyValue('--kc-tilt-y')),'');
   }
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await p.close();
  }
 }finally{await b.close();}
});
