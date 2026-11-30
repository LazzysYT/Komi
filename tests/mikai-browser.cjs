'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.KOMI_PLAYWRIGHT||'playwright');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
 try {
  for(const width of [320,390,1280]) {
   const p=await browser.newPage({viewport:{width,height:810}});
   let metadataCalls=0, iframeCalls=0, playbackCalls=0;
   await p.route('https://komi.fixture/**',route=>{
    const u=new URL(route.request().url());
    if(u.pathname==='/api/ukrainian-catalog') return route.fulfill({json:{partial:false,items:u.searchParams.get('id')==='514'?[
     {provider:'AniHub',dub:true,url:'https://anihub.in.ua/anime/one-piece-4853'},
     {provider:'Hikka',url:'https://hikka.io/anime/one-piece-929f5d'},
     {provider:'AniHub',url:'https://bad.invalid/anime/one-piece'}
    ]:[]}});
    if(u.pathname!=='/api/mikai') return route.fulfill({body:'<!doctype html><title>Komi Fixture</title>'});
    if(u.searchParams.has('episode')) {
     playbackCalls++;
     assert.equal(u.searchParams.get('episode'),'7');
     assert.equal(u.searchParams.get('release'),'one:voice');
     return route.fulfill({json:{sources:[{url:'https://moonanime.art/fixture/7',provider:'MoonAnime'}]}});
    }
    metadataCalls++;
    const mode=u.searchParams.get('id');
    if(mode==='514')return route.fulfill({status:503,json:{error:'mikai_unavailable'}});
    return route.fulfill({json:mode==='512'?{found:true,licensed:true,licensor:'Netflix',url:'https://mikai.me/anime/100-example',releases:[]}:{
     found:true,url:'https://mikai.me/anime/100-example',releases:[
      {id:'one:voice',kind:'voice',team:'Команда UA',count:2,numbers:mode==='513'?[3,7]:[],players:mode==='513'?[{provider:'MoonAnime',numbers:[3,7]}]:[]},
      {id:'one:sub',kind:'sub',team:'Команда Sub',count:1,numbers:[7],players:mode==='513'?[{provider:'Fenix',numbers:[7]}]:[]}
     ]
    }});
   });
   await p.route('https://moonanime.art/**',route=>{iframeCalls++;return route.fulfill({body:'<p>Player fixture</p>'});});
   await p.goto('https://komi.fixture/');
   await p.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><style>'+read('komi-watch-compact-v6.css')+'</style><div id="watchModalContent"><div class="komi-watch-stage" id="original">Обычный плеер</div><div id="komiMikaiSlot"></div></div>');
   await p.addScriptTag({content:read('komi-mikai.js')});
   await p.evaluate(()=>window.KomiMikai.mount(511,7));
   assert.equal(metadataCalls,0);
   const panel=p.locator('#komiMikaiSlot details');
   assert.equal(await panel.locator('summary').textContent(),'Другие варианты просмотра · Mikai, AniHub, Hikka');
   assert.equal(await p.locator('#original + #komiMikaiSlot').count(),1);
   await panel.locator('summary').click();
   await panel.getByRole('heading',{name:'Украинская озвучка · UKR',exact:true}).waitFor();
   assert.match(await panel.textContent(),/Команда UA[\s\S]*Украинские субтитры[\s\S]*Команда Sub/);
   assert.equal(await panel.getByRole('link').getAttribute('href'),'https://mikai.me/anime/100-example');
   assert.equal(await panel.locator('iframe').count(),0);
   assert.equal(await p.locator('#original').count(),1);
   assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
   await p.evaluate(()=>{document.querySelector('#komiMikaiSlot').replaceChildren();window.KomiMikai.mount(512,7);});
   await panel.locator('summary').click();
   await panel.getByText('Официальный сервис: Netflix').waitFor();
   assert.equal(await panel.getByRole('button',{name:'Открыть плеер'}).count(),0);
   await p.evaluate(()=>{document.querySelector('#komiMikaiSlot').replaceChildren();window.KomiMikai.mount(513,7);});
   await panel.locator('summary').click();
   await panel.getByRole('button',{name:'Открыть плеер'}).waitFor();
   assert.equal(await panel.getByLabel('Серия на Mikai').inputValue(),'7');
   assert.equal(playbackCalls,0);
   await panel.getByRole('button',{name:'Открыть плеер'}).click();
   await panel.frameLocator('iframe').getByText('Player fixture').waitFor();
   assert.match(await panel.textContent(),/MoonAnime · Озвучка: UA.*Возможна реклама/);
   assert.equal(await panel.locator('iframe').getAttribute('sandbox'),'allow-scripts allow-same-origin allow-presentation');
   await panel.locator('summary').click();
   await panel.locator('iframe').waitFor({state:'detached'});
   assert.equal(metadataCalls,3);
   assert.equal(iframeCalls,1);
   await p.close();
  }
  console.log('PASS Mikai metadata, licensed title, opt-in iframe, responsive panel at 320/390/1280 px');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
