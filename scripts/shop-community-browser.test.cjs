'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const origin = 'https://komianime.online';
const root = path.join(__dirname, '..');
const programId = 'ab63ac9e-b355-4f96-b3f2-af07572ce91e';
const owner = '00000000-0000-0000-0000-000000000011';
const friend = '00000000-0000-0000-0000-000000000012';
const films = [
  {id:10408,title:'Лес светлячков',year:2011},
  {id:16782,title:'Сад изящных слов',year:2013},
  {id:14349,title:'Академия ведьмочек',year:2013},
];
const scripts = ['komi-shop-icons.js','komi-shop-catalog.js','komi-community-cinema.js',
 'komi-shop-v3.js','komi-shop-social.js','player-ux.js'];
const styles = ['komi.production.css','komi-shop-v5.css','komi-living-profile.css','komi-shop-v6-goods.css','komi-community-cinema.css'];
const html = '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'+
 styles.slice(0,4).map(f=>'<link rel="stylesheet" href="/'+f+'">').join('')+
 '<body><main id="mainContainer"><section class="kc-page"><div class="kc-tabs"></div></section></main>'+
 scripts.map(f=>'<script src="/'+f+'"></script>').join('');

async function fixture(page,url,guest=false){
 await page.route('**/*',route=>{
  const {origin:site,pathname}=new URL(route.request().url()),filename=pathname.slice(1);
  if(site!==origin)return route.abort();
  if(['/collection','/shop','/film-fixture'].includes(pathname))return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
  if(![...scripts,...styles].includes(filename)&&!/^assets\/shop-[a-z0-9-]+\/[a-z0-9-]+\.svg$/.test(filename))return route.abort();
  return route.fulfill({contentType:filename.endsWith('.svg')?'image/svg+xml':filename.endsWith('.css')?'text/css':'application/javascript',
   body:fs.readFileSync(path.join(root,filename))});
 });
 await page.goto(origin+url);
 await page.evaluate(({films,owner,friend,programId,guest})=>{
  window.currentUser=guest?null:{authUserId:owner};
  window.cinemaFixture={records:[],notes:null,watched:false,writes:[],program:{id:programId,author:'Киноман',label:'Летний сеанс',intro:'Два фильма после дождя.',films:films.slice(0,2)}};
  const f=window.cinemaFixture,resolve=fn=>({setHeader:()=>Promise.resolve(fn()),then:(ok,no)=>Promise.resolve(fn()).then(ok,no)});
  window._supabase={
   auth:{getSession:async()=>({data:{session:{user:{id:owner},access_token:'test-only'}}})},
   from(table){
    if(table==='komi_watched_episodes'){
     const builder={eq:()=>builder,order:()=>builder,range:async()=>({data:f.watched?[{season:1,episode_index:0}]:[]})};
     return {select:()=>builder,upsert:async()=>{f.watched=true;return {};}};
    }
    return {select:()=>table==='komi_friendships'?{or:()=>({limit:async()=>({data:[{user_a:owner,user_b:friend}]})})}:
     {in:async()=>({data:[{user_id:friend,display_name:'Друг Komi'}]})}};
   },
   rpc(name,args){
    return resolve(()=>{
     f.records.push([name,args]);
     if(name==='komi_viewer_program'){
      if(args.p_action==='search')return {data:films};
      if(args.p_action==='mine')return {data:[]};
      if(args.p_action==='share')return {data:f.program};
      if(args.p_action==='save')return {data:{...f.program,label:args.p_label,intro:args.p_intro,films:args.p_films.map(id=>films.find(film=>film.id===id))}};
     }
     if(name==='komi_shop_booster')return {data:null};
     if(name==='komi_postcard_gifts'){
      if(args.p_action==='send')f.writes.push(args);
      return {data:{sent:[],received:[{id:5,item:'frame_torii',from:'Друг Komi',date:'2026-11-29',postcard:'stars',note:'С праздником!'}]}};
     }
     if(name==='komi_shop_cosmetic_trade')return {data:[]};
     if(name==='komi_trade_suggestions'){
      if(args.p_offer!==undefined)f.writes.push(args);
      return {data:args.p_offer?{offered:['frame_origami'],matches:[{friend,offered:'frame_origami',wanted:'frame_torii'}]}:{offered:[],matches:[]}};
     }
     if(name==='komi_after_film'){
      if(!f.watched)return {data:null};
      if(args.p_action==='save')f.notes=args.p_note;
      if(args.p_action==='remove')f.notes=null;
      return {data:{note:f.notes,recommendations:films.map(film=>({...film,reason:'Общие жанры: Драма'}))}};
     }
     return {data:null};
    });
   }
  };
 },{films,owner,friend,programId,guest});
}

test('viewer routes can be assembled, reordered and opened from a guest link',async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  const page=await browser.newPage({viewport:{width:390,height:840}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await fixture(page,'/collection');
  await page.evaluate(()=>KomiCommunityCinema.mountCollection(document.querySelector('.kc-page')));
  await page.getByText('Маршруты от зрителей',{exact:true}).click();
  await page.getByRole('button',{name:'Собрать маршрут'}).click();
  await page.getByLabel('Название маршрута').fill('Фильмы на вечер');
  await page.getByLabel('Короткое вступление').fill('Для дождливого вечера.');
  await page.getByLabel('Найти фильм').fill('свет');
  await page.getByRole('button',{name:'Добавить Лес светлячков'}).click();
  await page.getByRole('button',{name:'Добавить Сад изящных слов'}).click();
  await page.getByRole('button',{name:'Поднять Сад изящных слов'}).click();
  await page.evaluate(()=>{
   const previous=document.querySelector('[data-kcc-programs]');
   const next=document.createElement('section');next.className='kc-page';next.innerHTML='<div class="kc-tabs"></div>';
   document.querySelector('.kc-page').replaceWith(next);
   KomiCommunityCinema.mountCollection(next,previous);
  });
  assert.equal(await page.getByLabel('Название маршрута').inputValue(),'Фильмы на вечер');
  await page.getByRole('button',{name:'Создать ссылку'}).click();
  assert.equal(await page.locator('.kcc-program h3').textContent(),'Фильмы на вечер');
  assert.deepEqual(await page.evaluate(()=>cinemaFixture.records.find(([,arg])=>arg.p_action==='save')[1].p_films),[16782,10408]);
  assert.equal(await page.locator('.kcc-program a').first().getAttribute('href'),'/anime/16782?season=1&episode=1#player');
  assert.deepEqual(errors,[]);
  await page.close();

  const guest=await browser.newPage({viewport:{width:320,height:780}});
  await fixture(guest,'/collection?program='+programId,true);
  await guest.evaluate(()=>KomiCommunityCinema.mountCollection(document.querySelector('.kc-page')));
  await guest.getByRole('heading',{name:'Летний сеанс'}).waitFor();
  assert.equal(await guest.locator('.kcc-shared li').count(),2);
  assert.equal(await guest.getByRole('button',{name:'Собрать маршрут'}).count(),0);
  assert.ok(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await guest.close();
 }finally{await browser.close();}
});

test('trade matches prefill the normal proposal and a received postcard opens with its selected animation',async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  const page=await browser.newPage({viewport:{width:390,height:850}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await fixture(page,'/shop?shop_category=frame');
  await page.evaluate(async owner=>{
   window.currentView='shop';
   window.KomiCollectionPerks={canGift:item=>item.id==='frame_torii'};
   const catalog=KomiShopCatalog;
   await catalog.checkWavePricing({rpc:async()=>({data:'20261129-amimagazin'})});
   await catalog.checkPricing({rpc:async name=>({data:name==='komi_shop_living_revision'?catalog.revision:name==='komi_shop_frame_atelier_revision'?catalog.frameAtelierRevision:catalog.animatedRevision})});
   const container=document.querySelector('#mainContainer'),store={owned:['frame_origami'],balance:150};
   window.renderAniCoinShop=()=>KomiShopV3.render(container,{owner,store,waveReady:true});
   renderAniCoinShop();KomiShopSocial.mount(container,{userId:owner,store});
  },owner);
  await page.getByText('Обмен косметики',{exact:true}).click();
  await page.getByRole('checkbox',{name:'Оригами'}).check();
  await page.getByRole('button',{name:'Подставить в предложение'}).click();
  assert.equal(await page.locator('.sv-wave-trade select[name="offered"]').inputValue(),'frame_origami');
  assert.equal(await page.locator('.sv-wave-trade select[name="wanted"]').inputValue(),'frame_torii');
  assert.equal(await page.evaluate(()=>cinemaFixture.records.some(([,a])=>a?.p_action==='send')),false);
  await page.locator('.sv7-extras > summary').click();
  await page.getByRole('button',{name:'Открыть открытку'}).click();
  const received=page.getByRole('dialog',{name:'Открытка от Друг Komi'});
  assert.match(await received.innerText(),/С праздником!/);
  assert.equal(await received.locator('[data-postcard="stars"] i').first().evaluate(node=>getComputedStyle(node).animationName),'kcc-stars-open');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await received.locator('i').first().evaluate(node=>getComputedStyle(node).animationName),'none');
  await received.getByRole('button',{name:'Закрыть открытку'}).click();
  await page.locator('.sv7-extras > summary').click();
  await page.evaluate(()=>KomiShopSocial.openGift('frame_torii'));
  await page.getByLabel('Оформление открытки').selectOption('film');
  await page.getByLabel('Пожелание (необязательно)').fill('Хорошего вечера!');
  await page.getByRole('button',{name:'Подарить за 25 AniCoin'}).click();
  await page.getByText('Подарок отправлен. Получатель увидит его в магазине.').waitFor();
  assert.equal(await page.evaluate(()=>cinemaFixture.writes.at(-1).p_style),'film');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

test('film completion exposes the private note and explained recommendations through the real player entry point',async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  const page=await browser.newPage({viewport:{width:390,height:850}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await fixture(page,'/film-fixture');
  await page.evaluate(owner=>{
   document.querySelector('#mainContainer').innerHTML='<section id="watchModal" class="active"><div id="watchModalContent"><div class="player-wrapper"><iframe title="Плеер"></iframe></div></div></section>';
   KomiPlayerUX.mount({animeId:'10408',filmType:'Фильм',userId:owner,authId:owner,client:_supabase,ownerIsCurrent:()=>true,episodeSlots:[[0]]});
  },owner);
  assert.equal(await page.locator('[data-kcc-after-film]').isVisible(),false);
  await page.getByRole('button',{name:'Отметить фильм просмотренным'}).click();
  await page.getByText('После титров',{exact:true}).click();
  await page.getByLabel('Личное впечатление').fill('Тихий и красивый фильм.');
  await page.getByRole('button',{name:'Сохранить впечатление'}).click();
  await page.getByText('Впечатление сохранено.').waitFor();
  assert.equal(await page.locator('.kcc-after-film li small').count(),3);
  assert.equal(await page.evaluate(()=>cinemaFixture.notes),'Тихий и красивый фильм.');
  await page.getByRole('button',{name:'Удалить заметку'}).click();
  await page.getByText('Заметка удалена.').waitFor();
  assert.equal(await page.getByLabel('Личное впечатление').inputValue(),'');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
