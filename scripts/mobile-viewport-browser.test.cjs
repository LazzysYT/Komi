'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const animePage = require('../api/anime');
let chromium;
try { ({chromium}=require('playwright')); } catch {}

const origin = 'https://komianime.online';
const root = path.resolve(__dirname,'..');
const art = '/assets/hero/daily/61967-pn7ZN5POA455AqIVejsL4YiKxiSv2.webp';
const host = 'cdcc511a-e4a0-4fe1-8707-a81ad6bcaa72';
const registry = [5114,61967,61316,61469,59903,56885,21,11061,16498,41467].map((id,index)=>({
  id:String(id),shikimoriId:id,title:'Приключения Komi '+(index+1),year:2026,type:'Сериал',shikiRating:8.1,
  genres:['Приключения'],poster:origin+art,banner:origin+art,desc:'Друзья отправляются в путешествие и открывают новые миры.',
  komiDetailsLoaded:true,episodeCount:2,episodes:[1,2].map(number=>({season:1,number,sources:{
    'Озвучка AniLibria':'https://media.test/episode.mp4','Субтитры':'https://media.test/embed'
  }}))
}));
const errorNames = [];

async function setup(browser, width, {weak=false,reduce=false}={}) {
  const page = await browser.newPage({viewport:{width,height:820},isMobile:true,hasTouch:true,deviceScaleFactor:1,
    reducedMotion:reduce?'reduce':'no-preference'});
  page.setDefaultTimeout(7500);
  page.on('pageerror',error=>errorNames.push(error.message));
  await page.addInitScript(weak=>{
    Object.defineProperty(navigator,'deviceMemory',{configurable:true,value:weak?4:8});
    Object.defineProperty(navigator,'hardwareConcurrency',{configurable:true,value:weak?4:8});
  },weak);
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'text/javascript',body:''});
    if(url.hostname==='media.test')return url.pathname==='/embed'?
      route.fulfill({contentType:'text/html',body:'<!doctype html><title>Плеер</title>'}):route.fulfill({status:404,body:''});
    if(url.origin!==origin||url.pathname.startsWith('/api/'))return route.fulfill({json:{}});
    if(/^\/anime\/\d+$/.test(url.pathname)&&url.hash!=='#player'){
      const valid=registry.find(item=>item.id===url.pathname.split('/').at(-1));
      const prior=global.fetch;
      global.fetch=async()=>Response.json(valid?[{shikimori_id:valid.shikimoriId,data:valid}]:[]);
      try{
        let html;
        const response={setHeader(){},end(value){html=value;}};
        await animePage({method:'GET',query:{id:valid?.id}},response);
        return await route.fulfill({status:response.statusCode,contentType:'text/html; charset=utf-8',body:html});
      } finally {global.fetch=prior;}
    }
    const routeFile=url.pathname.slice(1);
    const filename=['','catalog','profile','shop','collection','packs','partners','schedule'].includes(routeFile)
      ? 'index.html' : routeFile;
    const target=path.resolve(root,filename);
    if(!target.startsWith(root+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile())return route.abort();
    return route.fulfill({path:target});
  });
  return page;
}

async function viewportFits(page, name) {
  const result = await page.evaluate(()=>{
    const width=document.documentElement.clientWidth;
    const overflow=[...document.querySelectorAll('.komi-mobile-bar,.komi-hub-overlay,#komiSearchPanel[open],#komiQuickAccess[open],#komiFriendsDrawer.open,#watchPartyModal.active #watchPartyModalContent,#watchModal.active #watchModalContent,#authModal.active .modal-content,#shop,.kc-page')].flatMap(el=>{
      const box=el.getBoundingClientRect();
      return box.width&&(box.left < -1 || box.right > width+1)?[[el.id||el.className,Math.round(box.left),Math.round(box.right)]]:[];
    });
    return {width,scrollWidth:document.documentElement.scrollWidth,overflow};
  });
  assert.ok(result.scrollWidth<=result.width+1&&result.overflow.length===0,name+' '+JSON.stringify(result));
}

async function swipe(page, axis, distance, during) {
  const box=await page.locator('#heroSlider').boundingBox();
  const cdp=await page.context().newCDPSession(page);
  try{
    const x=box.x+box.width*.65,y=box.y+box.height*.41;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    for(let step=1;step<=8;step++)
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{
        x:x+(axis==='x'?distance*step/8:0),y:y+(axis==='y'?distance*step/8:0)
      }]});
    if(during)await during();
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }finally{await cdp.detach();}
}

async function sampleFrames(page,width) {
  const cdp=await page.context().newCDPSession(page);
  const cpuThrottle=Number(process.env.KOMI_MOBILE_CPU_RATE||4);
  try{
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpuThrottle});
    await page.evaluate(()=>{
      let last;
      window.komiFrameTimes=[];
      window.komiLongFrames=[];
      window.komiSampleFrames=true;
      if(PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')){
        window.komiFrameObserver=new PerformanceObserver(list=>{
          for(const entry of list.getEntries())window.komiLongFrames.push({
            ms:Math.round(entry.duration),scripts:entry.scripts.map(script=>[
              script.sourceURL?.split('/').at(-1)?.split('?')[0]||script.invoker,
              Math.round(script.duration)
            ])
          });
        });
        window.komiFrameObserver.observe({type:'long-animation-frame'});
      }
      function frame(at){
        if(!window.komiSampleFrames)return;
        if(last!==undefined)window.komiFrameTimes.push(at-last);
        last=at;
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
    await swipe(page,'x',-128);
    await swipe(page,'y',-125);
    await page.waitForTimeout(450);
    const {frames,longFrames}=await page.evaluate(()=>{
      window.komiSampleFrames=false;
      window.komiFrameObserver?.disconnect();
      return {frames:window.komiFrameTimes.toSorted((a,b)=>a-b),longFrames:window.komiLongFrames};
    });
    const pct=p=>frames[Math.floor((frames.length-1)*p)]?.toFixed(1);
    console.log('Mobile motion',JSON.stringify({width,cpuThrottle,samples:frames.length,
      medianMs:pct(.5),p95Ms:pct(.95),over25ms:frames.filter(value=>value>25).length,longFrames}));
    await page.evaluate(()=>scrollTo(0,0));
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
    await cdp.detach();
  }
}

test('touch navigation, swipe, accessible cards and app overlays fit 320, 375 and 414 px',{
  skip:!chromium,timeout:115000
},async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
  try{
    for(const width of [320,375,414]){
      const page=await setup(browser,width,{weak:width===320,reduce:width===414});
      await page.addInitScript(()=>localStorage.setItem('komi-winter-snow','off'));
      await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>window.KomiMobileMotion&&typeof startHeroAutoSlide==='function');
      await page.evaluate(registry=>{
        window.KomiHeroDaily=null;
        animeList=registry;
        komiHomePreviewCatalog=false;
        komiHomeCatalogReady=true;
        komiCatalogSearchReady=true;
        catalogInitialLoadComplete=true;
        if(typeof catalogInitialLoadFailed!=='undefined')catalogInitialLoadFailed=false;
        render();
        startHeroAutoSlide();
      },registry);
      const dock=page.getByRole('navigation',{name:'Основная навигация'});
      await dock.waitFor();
      assert.deepEqual(await dock.locator('a,button').evaluateAll(els=>els.map(el=>el.getAttribute('aria-label'))),['Главная','Каталог','Списки','Коллекции','Профиль']);
      assert.equal(await dock.getByRole('link',{name:'Главная'}).getAttribute('aria-current'),'page');
      assert.equal(await page.locator('.komi-mobile-bar,.komi-winter-flake').count(),0);
      assert.equal(await page.locator('#komiQuickAccess [data-komi-route=shop]').count(),1);
      const hero=page.locator('#heroSlider');
      await hero.waitFor();
      assert.ok(await hero.locator('.hero-slide').count()>1);
      const beforeSize=await hero.boundingBox();
      assert.ok(Math.abs(beforeSize.height-Math.max(372,820*.45))<2);
      const initiallyHidden=hero.locator('.hero-slide[aria-hidden="true"]:not([data-komi-hero-visited])');
      assert.ok(await initiallyHidden.count());
      assert.ok((await initiallyHidden.evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).contentVisibility))).every(v=>v==='hidden'));

      const rail=page.locator('.komi-home-rail').first();
      assert.equal(await rail.evaluate(el=>getComputedStyle(el).scrollSnapType),'x');
      const active=()=>hero.locator('.hero-slide.active').getAttribute('aria-label');
      const before=await active();
      await swipe(page,'x',-119,async()=>{
        assert.equal(await hero.getAttribute('data-komi-swipe'),'dragging');
        if(width!==414)assert.match(await hero.locator('[data-komi-swipe-front]').evaluate(el=>el.style.transform),/translate3d\(-/);
      });
      assert.notEqual(await active(),before,'one horizontal drag advances exactly one slide');
      const nowActive=hero.locator('.hero-slide.active');
      assert.equal(await nowActive.getAttribute('data-komi-hero-visited'),'');
      assert.equal(await nowActive.evaluate(el=>getComputedStyle(el).contentVisibility),'visible');
      assert.ok(Math.abs((await hero.boundingBox()).height-beforeSize.height)<1);

      const selected=await active();
      await swipe(page,'y',-102);
      assert.equal(await active(),selected,'vertical movement scrolls the page');
      assert.ok(await page.evaluate(()=>scrollY>20));
      // Chrome consumes the first touch after a fling to stop momentum. Wait
      // for that scroll to finish before testing the next, independent tap.
      await page.waitForFunction(()=>{
        const now=performance.now();
        if(window.lastKomiSwipeY!==scrollY){
          window.lastKomiSwipeY=scrollY;
          window.lastKomiSwipeFrame=now;
        }
        return now-window.lastKomiSwipeFrame>=150;
      });
      await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
      await page.waitForFunction(()=>scrollY===0);
      await viewportFits(page,'home '+width);
      if(process.env.KOMI_MOBILE_TRACE&&width!==414)await sampleFrames(page,width);

      // Chromium can consume a tap to stop the preceding touch fling even
      // after scrollTo reports the final position. Tap is covered in a separate
      // fresh navigation below. Exercise the keyboard entry point here.
      await page.keyboard.press('Control+k');
      await page.locator('#komiSearchPanel:modal').waitFor();
      assert.equal(await page.locator('#searchInput').evaluate(el=>el===document.activeElement),true);
      await viewportFits(page,'search '+width);
      await page.keyboard.press('Escape');
      await page.locator('#komiJourneyAccount').tap();
      await viewportFits(page,'account menu '+width);
      await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'Люди и друзья',exact:true}).tap();
      await page.locator('#komiFriendsDrawer.open').waitFor();
      await viewportFits(page,'people drawer '+width);
      await page.locator('#komiFriendsDrawer .komi-friends-close').tap();
      await dock.getByRole('link',{name:'Каталог'}).tap();
      await page.locator('.komi-catalog-v6').waitFor();
      assert.equal(await dock.getByRole('link',{name:'Каталог'}).getAttribute('aria-current'),'page');
      const card=page.locator('.komi-motion-card').first();
      await card.waitFor();
      const link=card.locator('a.komi-discovery-card');
      const titleUrl=await link.getAttribute('href');
      assert.match(titleUrl,/^\/anime\/\d+/);
      await card.locator('[data-komi-card-actions]').tap();
      assert.equal(await card.getByRole('button',{name:/^Смотреть:/}).isVisible(),true);
      assert.equal(await link.locator('button,a').count(),0);
      const badge=card.locator('[data-komi-quick-open]');
      assert.ok((await badge.boundingBox()).width>=32);
      await badge.tap();
      await page.locator('#authModal.active').waitFor();
      await page.evaluate(()=>closeAuthModal());
      await viewportFits(page,'catalog '+width);
      await link.locator('.komi-discovery-poster').tap();
      await page.waitForURL(url=>url.pathname===titleUrl);
      await page.getByRole('navigation',{name:'Основная навигация'}).waitFor();
      await viewportFits(page,'title '+width);
      await page.locator('details:has(.komi-standalone-panel) > summary').tap();
      await page.locator('.komi-standalone-panel').getByRole('link',{name:'Watch Party'}).tap();
      await page.locator('#authModal.active').waitFor();
      await viewportFits(page,'standalone Watch Party link '+width);
      await page.evaluate(()=>closeAuthModal());

      const profileTab=dock.getByRole('button',{name:'Профиль'});
      const guestLocation=page.url();
      await profileTab.tap();
      await page.locator('#authModal.active').waitFor();
      assert.equal(page.url(),guestLocation);
      await page.evaluate(()=>closeAuthModal());
      await page.locator('#komiJourneyAccount').tap();
      await page.locator('#komiProfileMenuLink').tap();
      await page.locator('#authModal.active').waitFor();
      await viewportFits(page,'auth '+width);
      await page.evaluate(()=>closeAuthModal());
      await page.evaluate(({host,registry})=>{
        animeList=registry;
        currentUser={authUserId:host,username:'mobile_viewer'};
        const room={id:'cfcfc450-2a5a-4dcf-9173-6bee7caaadcf',host,anime_id:registry[0].id,name:'Мобильная комната',
          episode:0,source:'Озвучка AniLibria',playing:false,position:0,messages:[],changed_at:new Date().toISOString()};
        window.checkRoom=room;
        _supabase={rpc:async(name,params)=>{
          if(name==='komi_party_presence')return {data:[{username:'mobile_viewer',displayName:'Зритель Komi',host:true}]};
          if(name==='komi_party_queue')return {data:{items:[]}};
          return {data:params?.action==='list'?[]:room};
        }};
      },{host,registry});
      await page.locator('#komiJourneyAccount').tap();
      await page.locator('#komiQuickAccess [data-komi-click="watch-party"]').tap();
      await page.locator('#partyLobbyTitle').waitFor();
      assert.equal(await page.locator('#komiMasthead .komi-journey-nav [data-komi-click="watch-party"]').getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('#komiMasthead .komi-bottom-nav').isVisible(),false,'mobile bar must not cover the Watch Party dialog');
      await viewportFits(page,'party lobby '+width);
      await page.evaluate(()=>enterParty(window.checkRoom));
      await page.locator('#partyRoomTitle').waitFor();
      await viewportFits(page,'party room '+width);
      await page.evaluate(async()=>{
        await leaveWatchPartyRoom();
        _supabase=null;
      });
      await Promise.all([page.waitForURL(origin+'/profile'),profileTab.tap()]);
      await viewportFits(page,'signed-in profile '+width);
      await page.evaluate(()=>{currentUser=null;});

      for(const route of ['mine','collection','schedule','partners','shop','profile']){
        await page.evaluate(route=>navigate(route),route);
        await viewportFits(page,route+' '+width);
      }
      await page.goto(origin+'/packs',{waitUntil:'domcontentloaded'});
      await page.locator('.kc-packs-page').waitFor();
      await viewportFits(page,'packs '+width);
      await page.goto(origin+'/premium.html',{waitUntil:'domcontentloaded'});
      await page.getByRole('table',{name:'Что даёт Komi Premium'}).waitFor();
      await page.getByRole('navigation',{name:'Основная навигация'}).waitFor();
      await viewportFits(page,'premium '+width);
      await page.close();
    }
    const tablet=await setup(browser,768);
    await tablet.goto(origin+'/',{waitUntil:'domcontentloaded'});
    assert.equal(await tablet.locator('.komi-mobile-bar').isVisible(),false);
    assert.equal(await tablet.getByRole('button',{name:'Профиль',exact:true}).isVisible(),true);
    await viewportFits(tablet,'768 px breakpoint');
    await tablet.close();
    assert.deepEqual(errorNames,[]);
  }finally{await browser.close();}
});

test('mobile dock is fully hidden while body-level quick search is open and restores on every exit',{
  skip:!chromium,timeout:50000
},async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
  try {
    for (const width of [320,375,767]) {
      const page=await setup(browser,width,{reduce:width===375});
      await page.goto(origin+'/',{waitUntil:'load'});
      await page.waitForFunction(()=>typeof window.KomiHybridSearch?.openHeaderSearch==='function');
      await page.evaluate(rows=>{animeList=rows;},registry);
      const dock=page.locator('.komi-bottom-nav');
      const panel=page.locator('body > #komiSearchPanel');
      const trigger=page.locator('#komiSearchTrigger');
      const assertRestored=async({focus=true}={})=>{
        await panel.waitFor({state:'hidden'});
        await dock.waitFor({state:'visible'});
        await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.komi-bottom-nav')).opacity)===1);
        assert.equal(await trigger.getAttribute('aria-expanded'),'false');
        if(focus)assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);
      };
      const open=async(useKey)=>{
        if(useKey)await page.keyboard.press('Control+k');
        else await trigger.tap();
        await panel.waitFor();
        assert.equal(await panel.evaluate(el=>el.matches(':modal')),true);
        assert.equal(await trigger.getAttribute('aria-expanded'),'true');
        assert.equal(await dock.isVisible(),false);
        assert.deepEqual(await dock.evaluate(el=>{
          const css=getComputedStyle(el);
          return [css.visibility,css.opacity,css.pointerEvents];
        }),['hidden','0','none']);
        assert.equal(await panel.evaluate(el=>getComputedStyle(el,'::backdrop').backgroundColor),'rgba(9, 9, 13, 0.76)');
        assert.equal(await panel.locator('#searchInput').evaluate(el=>document.activeElement===el),true);
      };
      await dock.waitFor();
      const motion=await dock.evaluate(el=>getComputedStyle(el).transitionDuration);
      assert.equal(motion,width===375?'0s':'0.16s');
      await open(true);
      await page.keyboard.press('Escape');
      await assertRestored();
      await open(false);
      await page.touchscreen.tap(5,40);
      await assertRestored();
      await open(true);
      const first=panel.locator('.search-dropdown-item').filter({hasText:registry[0].title}).first();
      await first.waitFor();
      await Promise.all([page.waitForURL(origin+'/anime/'+registry[0].id),first.tap()]);
      await dock.waitFor();
      assert.equal(await panel.isVisible(),false);
      assert.equal(await dock.evaluate(el=>getComputedStyle(el).opacity),'1');
      await page.close();
    }
  }finally{await browser.close();}
});
