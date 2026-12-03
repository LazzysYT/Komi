'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'), origin='https://komianime.online';
(async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined,args:['--no-sandbox']});
 try {
  for (const [width,mode] of [[390,'fallback'],[390,'public'],[1440,'server']]) {
   const p=await b.newPage({viewport:{width,height:900}});
   p.setDefaultTimeout(9000);
   let requests=[], directCalls=0, iframeCalls=0, releaseResponse;
   let gate=new Promise(resolve=>{releaseResponse=resolve;});
   await p.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin==='https://ashdi.vip'){
     iframeCalls++;
     return route.fulfill({contentType:'text/html',body:'<h1>ASHDI fixture</h1>'});
    }
    if(u.origin==='https://api.mikai.me'){
     directCalls++;
     assert.equal(u.pathname,'/public/v1/anime/mal:40930/player');
     assert.equal(route.request().headers().authorization,undefined);
     return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,result:{
      licensed:false,anime:{ids:{mal:40930,mikai:7530,slug:'azur'}},
      releases:['voice','sub'].map(kind=>({kind,teams:[{name:'Anime Classic'}],episodes:[
       {number:8,sources:[{provider:'ashdi',embedUrl:'https://ashdi.vip/vod/8'}]},
       {number:9,sources:[{provider:'ashdi',embedUrl:'https://ashdi.vip/vod/'+(kind==='voice'?307694:288150)}]}
      ]}))
     }}});
    }
    if(u.origin!==origin) {
     if(u.hostname==='kodikplayer.com') return route.fulfill({body:'Kodik test'});
     if(u.hostname==='alloha.yani.tv') return route.fulfill({body:'Alloha test'});
     return route.fulfill({json:{}});
    }
    if(u.pathname==='/api/mikai' && u.searchParams.has('watchEpisode')){
     const id=u.searchParams.get('id'), ep=u.searchParams.get('watchEpisode');
     requests.push([id,ep]);await gate;
     if(mode==='fallback' && ep==='9')return route.fulfill({status:503,json:{error:'mikai_unavailable',allowPublicLookup:true}});
     if(mode==='public' && ep==='9')return route.fulfill({json:{publicLookup:true}});
     return route.fulfill({json:{url:'https://mikai.me/anime/7530-azur',tracks:ep==='9'?[
      {kind:'voice',team:'Anime Classic',url:'https://ashdi.vip/vod/307694'},
      {kind:'sub',team:'Anime Classic',url:'https://ashdi.vip/vod/288150'},
      {kind:'voice',team:'Invalid',url:'https://ashdi.vip.invalid/vod/11'}
     ]:[]}});
    }
    if(u.pathname.startsWith('/api/'))return route.fulfill({json:{}});
    const f=u.pathname.slice(1);
    if(!f||/^anime\/\d+$/.test(f))return route.fulfill({contentType:'text/html',path:path.join(root,'index.html')});
    if(!/^[a-z0-9_./-]+$/i.test(f))return route.abort();
    const target=path.join(root,f);
    return fs.existsSync(target)&&fs.statSync(target).isFile()?route.fulfill({path:target}):route.abort();
   });
   await p.goto(origin+'/',{waitUntil:'domcontentloaded'});
   await p.waitForFunction(()=>typeof window.KomiMikai?.ashdiTracks==='function'&&typeof window.KomiMobileSheets?.openSource==='function');
   await p.evaluate(async()=>{
    const episode=(season,number)=>({season,number,sources:{
     'RUS · AniDUB':'https://kodikplayer.com/serial/fixture-'+number,
     'RUS · Alloha (Плеер Alloha)':'https://alloha.yani.tv/fixture-'+number
    }});
    const base={id:'40930',malId:40930,title:'Лазурный путь',type:'ТВ Сериал',year:2021,komiDetailsLoaded:true,
      episodes:[episode(1,9),episode(1,10)]};
    animeList=[base,{...base,id:'9999',malId:9999,title:'Два сезона',episodes:[episode(1,9),episode(2,9)]}];
    localStorage.setItem('komi_adfree_only_v1','false');
    await openWatchModal('40930',1,0,'RUS · AniDUB');
   });
   const picker=p.locator('#komiWatchPlayerSelect'), iframe=p.locator('.komi-watch-stage iframe');
   assert.equal(await picker.inputValue(),'kodik');
   assert.equal(await picker.locator('option[value=alloha]').count(),1);
   assert.equal(await picker.locator('option[value=ashdi]').count(),0);
   releaseResponse();
   const opt=picker.locator('option[value=ashdi]');
   await opt.waitFor({state:'attached'});
   assert.equal(await opt.textContent(),'ASHDI · UA / UA SUB');
   assert.equal(iframeCalls,0,'ASHDI must not load until selected');
   if(width===390){
    await p.locator('.komi-mobile-watch-player').click();
    await p.locator('#komiMobileSheet').getByRole('button',{name:'ASHDI · UA / UA SUB',exact:true}).click();
   } else await picker.selectOption('ashdi');
   await p.waitForFunction(()=>document.querySelector('#komiWatchPlayerSelect')?.value==='ashdi');
   await iframe.waitFor();
   assert.match(await iframe.getAttribute('src'),/^https:\/\/ashdi.vip\/vod\/307694$/);
   assert.match(await p.locator('.komi-cinema-v7').textContent(),/Внешний плеер · возможна реклама/);
   assert.equal(await p.getByRole('link',{name:'Источник: Mikai ↗'}).getAttribute('href'),'https://mikai.me/anime/7530-azur');
   await p.evaluate(()=>openWatchModal('40930',1,1));
   assert.equal(await picker.locator('option[value=ashdi]').count(),0,'no substitute for another episode');
   assert.equal(await picker.inputValue(),'kodik');
   await p.evaluate(()=>openWatchModal('9999',2,0));
   assert.equal(await picker.locator('option[value=ashdi]').count(),0,'do not guess flattened episode numbers across seasons');
   assert.deepEqual(requests,[['40930','9'],['40930','10']]);
   assert.equal(directCalls,mode==='server'?0:1,'reuse the exact lookup and never call it when not approved');
   await p.close();
  }
 } finally {await b.close();}
 console.log('PASS ASHDI exact episode, consent, mobile/desktop picker, fallback and attribution');
})().catch(e=>{console.error(e);process.exitCode=1;});
