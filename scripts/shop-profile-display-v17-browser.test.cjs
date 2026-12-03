'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),test=require('node:test');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.join(__dirname,'..'),origin='https://komianime.online';
const styles=['komi.production.css','profile-premium-mono.css','komi-shop-v5.css','komi-living-profile.css','komi-shop-v6-goods.css','komi-shop-profile-editions.css','komi-profile-display-v17.css'];
const scripts=['komi-shop-icons.js','komi-shop-reactions.js','komi-shop-catalog.js','komi-shop-v3.js','profile-premium.js','komi-premium-store.js','anicoin.js'];
const html='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'+
 styles.map(f=>'<link rel="stylesheet" href="/'+f+'">').join('')+
 '<body class="komi-media-hub"><main id="mainContainer"></main>'+
 scripts.map(f=>'<script src="/'+f+'"></script>').join('')+'</body></html>';
const subjects=['/assets/collection/frieren/frieren.webp','/assets/collection/alchemist/edward.webp','/assets/collection/demon/tanjiro.webp'];
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="280" height="420"><rect width="100%" height="100%" fill="#31548a"/></svg>';
async function mount(browser,width,{reducedMotion='reduce'}={}){
 const page=await browser.newPage({viewport:{width,height:880},reducedMotion,serviceWorkers:'block'});
 page.setDefaultTimeout(5000);
 const errors=[],requests=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const u=new URL(route.request().url()),f=u.pathname.slice(1);
  if(u.hostname==='poster.example'&&u.pathname==='/favorite.webp')return route.fulfill({contentType:'image/svg+xml',body:svg});
  if(u.origin!==origin)return route.abort();
  if(u.pathname==='/shop')return route.fulfill({contentType:'text/html',body:html});
  if(subjects.includes(u.pathname)){
   requests.push(u.pathname);return route.fulfill({path:path.join(root,f),contentType:'image/webp'});
  }
  if(!styles.includes(f)&&!scripts.includes(f))return route.abort();
  return route.fulfill({path:path.join(root,f),contentType:f.endsWith('.css')?'text/css':'application/javascript'});
 });
 await page.goto(origin+'/shop');
 await page.evaluate(async()=>{
  window.currentView='shop';window.currentUser={authUserId:'shop-owner',username:'fixture'};
  const catalog=KomiShopCatalog; const getMain=()=>document.getElementById('mainContainer');
  await catalog.checkProfileEditionPricing({rpc:async()=>({data:catalog.profileEditionRevision})});
  await catalog.checkPricing({rpc:async name=>({data:name==='komi_shop_living_revision'?catalog.revision:name==='komi_shop_frame_atelier_revision'?catalog.frameAtelierRevision:catalog.animatedRevision})});
  window.shopFixture={owner:'shop-owner',store:{owned:[],balance:100},displayName:'Киноман',favorites:[]};
  window.renderAniCoinShop=()=>KomiShopV3.render(getMain(),window.shopFixture);
  window.renderAniCoinShop();
 });
 return {page,errors,requests};
}
test('XP illustrates checkpoints and remaining XP; showcases load bundled art instead of dummy numbered panels', {skip:!chromium,timeout:45000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  for(const width of [1440,390,320]){
   const {page,errors,requests}=await mount(browser,width);
   const search=page.locator('[data-v7-search]'),find=label=>search.fill(label);
   const tile=id=>page.locator('[data-item-id="'+id+'"]');
   const projection=tile('xp_projection_film'),chart=tile('xp_star_chart');
   await find('Проекционная плёнка');
   assert.match(await projection.locator('.komi-display-xp-next').innerText(),/До уровня 9: 170 XP/);
   assert.equal(await projection.locator('.komi-display-checkpoints i').count(),4);
   assert.equal(await projection.locator('.komi-display-checkpoints [data-reached]').count(),2);
   assert.equal(await projection.locator('progress').getAttribute('value'),'330');
   const materials=loc=>loc.locator('.komi-display-xp').evaluate(el=>getComputedStyle(el).getPropertyValue('--display-xp-stock').trim());
   const filmColor=await materials(projection);
   if(process.env.KOMI_DISPLAY_QA)await projection.screenshot({path:path.join(process.env.KOMI_DISPLAY_QA,'shop-xp-'+width+'.png')});
   await find('Карта созвездий');
   assert.notEqual(await materials(chart),filmColor);
   const showcase=tile('showcase_manga_triptych'),reels=showcase.locator('.komi-display-reels');
   await find('Три страницы манги');
   assert.match(await showcase.locator('.komi-display-shelf-head').innerText(),/Пример/);
   // The preview renders lazily; exercise the real bundled images after
   // the current search result is visible and requests have settled.
   await reels.scrollIntoViewIfNeeded();
   await page.waitForFunction(() => {
    const imgs = document.querySelectorAll('[data-item-id="showcase_manga_triptych"] .komi-display-reels img');
    return imgs.length === 3 && [...imgs].every(img => img.complete && img.naturalWidth > 0);
   },null,{timeout:5000});
   await reels.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
   assert.equal(await reels.locator('img').count(),3);
   assert.deepEqual(new Set(requests),new Set(subjects));
   assert.match(await reels.innerText(),/Фрирен/);
   assert.equal(await reels.locator('img').first().evaluate(img=>getComputedStyle(img).filter),'grayscale(1) contrast(1.08)');
   assert.equal(await showcase.evaluate(tile=>{
    const art=tile.querySelector('.sv3-item-scene').getBoundingClientRect();
    const poster=tile.querySelector('.komi-display-shelf').getBoundingClientRect();
    return poster.left>=art.left-1&&poster.right<=art.right+1&&poster.top>=art.top-1&&poster.bottom<=art.bottom+1;
   }),true);
   if(process.env.KOMI_DISPLAY_QA)await showcase.screenshot({path:path.join(process.env.KOMI_DISPLAY_QA,'shop-display-'+width+'.png')});
   await page.evaluate(()=>{
    shopFixture.favorites=[
     {title:'Личное избранное',poster:'https://poster.example/favorite.webp'},
     {title:'Пропавшая обложка',poster:'https://poster.example/offline.webp'},
     {title:'Безопасный заголовок',poster:'javascript:alert(1)'}
    ];
    window.komiServerXpState={owner:'other-account',data:{level:12,xp:5940}};
    const foreignProgress=aniCoinShopXpPreview('shop-owner');
    if(foreignProgress!==null)throw Error('XP from different account reached fitting');
    window.komiServerXpState.owner='shop-owner';
    shopFixture.xpProgress=aniCoinShopXpPreview('shop-owner');
    renderAniCoinShop();
   });
   assert.equal(await showcase.locator('[data-komi-showcase-kind=favorites]').count(),1);
   assert.equal(await reels.locator('img').count(),2);
   await reels.locator('img[hidden]').waitFor({state:'attached'});
   assert.match(await reels.innerText(),/Пропавшая обложка/);
   assert.match(await reels.innerText(),/Безопасный заголовок/);
   await showcase.locator('[data-v3-try]').click();
   assert.match(await page.locator('#sv7ProfilePreview .komi-display-shelf').innerText(),/Личное избранное/);
   if(width<=980)await page.locator('[data-sv14-close]').click();
   await find('Проекционная плёнка');
   await projection.locator('[data-v3-try]').click();
   assert.equal(await page.locator('#sv7ProfilePreview .komi-display-xp').getAttribute('data-komi-xp-kind'),'verified');
   assert.match(await page.locator('#sv7ProfilePreview .komi-display-xp-next').innerText(),/До уровня 13: 60 XP/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
   assert.deepEqual(errors,[]);await page.close();
  }
 }finally{await browser.close();}
});
test('equipped profile decorates only actual favorites and keeps the exact XP meter value', {skip:!chromium,timeout:20000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  const {page,errors}=await mount(browser,390);
  await page.evaluate(async()=>{
   window.currentView='profile';window.KomiPremium={idForUsername:()=> 'shop-owner'};
   document.querySelector('main').innerHTML='<section id="profile" class="komi-profile-premium-mono" data-profile-user="fixture">'+
    '<div class="profile-header-card"><section data-komi-shop-showcase class="komi-shop-favorite-showcase" hidden><h3>Топ избранного</h3><div class="komi-shop-favorite-list">'+
    '<a data-komi-shop-favorite href="/anime/52991"><img src="https://poster.example/favorite.webp" alt=""><span>Фрирен</span></a>'+
    '</div></section></div>'+KomiProfileUI.summary({level:12,xp:375,multiplier:1,canReadMetrics:false})+'</section>';
   window.equip={user_id:'shop-owner',xp_id:'xp_rainfall_meter',showcase_id:'showcase_neon_marquee'};
   KomiPremiumStore.setClient({from:()=>({select(){return this;},limit:async()=>({data:[equip]})})});
   await KomiPremiumStore.refresh();
  });
  assert.equal(await page.locator('.komi-display-xp-equipped progress').evaluate(p=>p.value),375);
  assert.equal(await page.locator('.komi-display-xp-equipped .komi-display-checkpoints [data-reached]').count(),3);
  assert.match(await page.locator('.profile-xp-remaining').innerText(),/125 XP/);
  const shelf=page.locator('.komi-display-shelf[data-komi-shop-showcase]');
  assert.match(await shelf.getByRole('heading').innerText(),/Неоновая афиша/);
  assert.equal(await shelf.getByRole('link',{name:'Фрирен'}).getAttribute('href'),'/anime/52991');
  assert.equal(await shelf.locator('img').count(),1);
  await page.evaluate(async()=>{document.querySelector('.komi-shop-favorite-list').replaceChildren();await KomiPremiumStore.refresh();});
  assert.equal(await shelf.isHidden(),true);
  await page.evaluate(async()=>{window.equip={user_id:'shop-owner'};await KomiPremiumStore.refresh();});
  assert.equal(await page.locator('.komi-display-xp-equipped').count(),0);
  assert.equal(await page.locator('.profile-xp-capsule progress').evaluate(p=>p.value),375);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
