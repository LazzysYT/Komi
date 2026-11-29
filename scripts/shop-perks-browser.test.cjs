'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const test=require('node:test');
const root=path.join(__dirname,'..'),origin='https://komianime.online';
const scripts=['komi-shop-catalog.js','komi-collection-perks.js'];
const styles=['komi.production.css','komi-shop-v5.css','komi-living-profile.css','komi-collection-perks.css'];
const html='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'+
 styles.slice(0,3).map(f=>'<link rel="stylesheet" href="/'+f+'">').join('')+
 '<body style="background:#101012;color:#fff"><main id="main"></main>'+scripts.map(f=>'<script src="/'+f+'"></script>').join('');
async function mount(page){
 await page.route('**/*',route=>{
  const url=new URL(route.request().url()),f=url.pathname.slice(1);
  if(url.origin!==origin)return route.abort();
  if(f==='shop')return route.fulfill({contentType:'text/html',body:html});
  if(!scripts.includes(f)&&!styles.includes(f))return route.abort();
  return route.fulfill({contentType:f.endsWith('.css')?'text/css':'application/javascript',body:fs.readFileSync(path.join(root,f))});
 });
 await page.goto(origin+'/shop');
 await page.evaluate(async()=>{
  const owner='alice',friend='ben';
  let wishes=[],completed=false,awarded=false;
  const steps=[10408,16782,14349].map((anime_id,i)=>({anime_id,season:1,available:true,title:['Светлячки','Сад','Академия'][i]}));
  window.currentUser={authUserId:owner};
  window.operations=[];
  window.gifts=[];
  window.KomiShopSocial={friends:()=>[{id:friend,name:'Бен'}],openGift:(...args)=>window.gifts.push(args)};
  window.completeRoute=()=>{completed=true;};
  window._supabase={
   auth:{getSession:async()=>({data:{session:{user:{id:window.currentUser.authUserId},access_token:'fixture'}}})},
   rpc(name,args={}){
    const run=async()=>{
     window.operations.push([name,args]);
     if(name==='komi_shop_perks_revision')return {data:'20261129-shop-journal-routes'};
     if(name==='komi_shop_animated_revision')return {data:'20261127-animated-shop'};
     if(name==='komi_shop_amimagazin_revision')return {data:'20261129-amimagazin'};
     if(name==='komi_shop_wishlist'){
      if(args.p_target===friend)return {data:['frame_torii','set:anime-cyber']};
      if(args.p_action==='save')wishes=args.p_wanted?[...new Set([...wishes,args.p_item])]:wishes.filter(id=>id!==args.p_item);
      return {data:wishes};
     }
     if(name==='komi_anicoin_history'){
      const event={id:'35',kind:'gift_sent',item:'frame_torii',delta:-25,at:'2026-11-29T20:30:00Z'};
      const trade={id:'10',kind:'trade',item:'frame_torii',other:'plate_letter',delta:0,at:'2026-11-28T20:30:00Z'};
      return {data:args.p_before_id?[trade]:Array.from({length:26},(_,i)=>({...event,id:String(35-i)}))};
     }
     if(name==='komi_collection_routes'){
      if(args.p_action==='claim'&&completed)awarded=true;
      return {data:[{id:'summer-shorts',label:'Летний фестиваль короткого метра',description:'Три фильма',stamp:'Печать летнего кино',
       palette:'festival',earned_at:awarded?'2026-11-29T20:30:00Z':null,steps:steps.map(step=>({...step,done:completed}))}]};
     }
     if(name==='komi_profile_route_stamps')return {data:awarded?[{label:'Печать летнего кино',palette:'festival'}]:[]};
     throw Error(name);
    };
    const reply=run();reply.setHeader=()=>reply;return reply;
   }
  };
  await window.KomiShopCatalog.checkWavePricing(window._supabase);
  window.shopFixture=()=>{
   const main=document.getElementById('main');
   main.innerHTML='<section id="shop" class="komi-shop-v3 komi-shop-studio"><div class="sv3-topbar">Магазин</div><article class="sv3-item komi-coin-card" data-item-type="frame" data-item-id="frame_torii"><div class="sv3-item-badges"><span class="komi-shop-rarity">Редкий</span></div><div class="sv3-item-scene">Врата тории</div></article><article class="sv-animated-set"><button data-animated-set="anime-cyber">Ночной город</button></article></section>';
   return window.KomiCollectionPerks.mountShop(main);
  };
  await window.shopFixture();
 });
}
test('wishes, private named history and profile route stamps render and stay usable on desktop and phone',async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  for(const width of [1440,320]){
   const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await mount(page);
   const wish=page.getByRole('button',{name:'Добавить в вишлист Врата тории'});
   await wish.waitFor();
   await page.waitForFunction(()=>document.getElementById('komi-collection-perks-style')?.sheet);
   assert.deepEqual(await wish.evaluate(node=>[node.offsetWidth,getComputedStyle(node).pointerEvents]),[36,'auto']);
   await wish.click();
   await page.waitForFunction(()=>document.querySelector('[data-kp-wish="frame_torii"]').getAttribute('aria-pressed')==='true');
   await page.locator('[data-kp-wish="set:anime-cyber"]').click();
   await page.waitForFunction(()=>document.querySelector('[data-kp-wish="set:anime-cyber"]').getAttribute('aria-pressed')==='true');
   await page.locator('[data-kp-wishlist] summary').click();
   assert.equal(await page.locator('.kp-wish-row').count(),2);
   await page.getByLabel('Чей вишлист открыть').selectOption('ben');
   await page.getByRole('button',{name:'Подарить · 25 AC',exact:true}).click();
   assert.deepEqual(await page.evaluate(()=>window.gifts),[['frame_torii','ben']]);
   assert.ok(await page.getByRole('button',{name:'Механическая рамка · 25 AC',exact:true}).isVisible());
   await page.locator('[data-kp-history] summary').click();
   await page.getByRole('button',{name:'Показать ещё',exact:true}).click();
   const trade=page.getByText('Отдано: Врата тории · Получено: Письмо',{exact:true});
   await trade.waitFor();
   assert.equal(await page.locator('.kp-history-row').count(),26);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.evaluate(async()=>{
    const main=document.getElementById('main');
    main.innerHTML='<section class="kc-page"><nav class="kc-tabs">Паки</nav></section>';
    await window.KomiCollectionPerks.mountCollection(main.firstChild);
   });
   await page.locator('[data-kp-routes] summary').click();
   const film=page.getByRole('link',{name:'Светлячки',exact:true});
   await film.waitFor();
   assert.equal(await film.getAttribute('href'),'/anime/10408?season=1&episode=1#player');
   assert.equal(await page.getByRole('button',{name:'Забрать печать'}).isDisabled(),true);
   await page.evaluate(()=>window.completeRoute());
   await page.getByRole('button',{name:'Обновить прогресс'}).click();
   await page.getByRole('button',{name:'Забрать печать'}).click();
   await page.locator('.kp-route-earned').waitFor();
   await page.evaluate(async()=>{
    const main=document.getElementById('main');
    main.innerHTML='<section class="kp-profile-panel" hidden></section>';
    await window.KomiCollectionPerks.mountProfile(main.firstChild,'alice');
   });
   assert.match(await page.locator('.kp-profile-panel').innerText(),/Печати за маршруты[\s\S]*Печать летнего кино/);
   assert.deepEqual(errors,[]);
   await page.close();
  }
 }finally{await browser.close();}
});
