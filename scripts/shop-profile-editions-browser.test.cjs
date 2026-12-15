'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),test=require('node:test');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.join(__dirname,'..'),origin='https://komianime.online';
const styles=['komi.production.css','komi-shop-v5.css','komi-living-profile.css','komi-shop-v6-goods.css','komi-shop-profile-editions.css','komi-profile-display-v17.css','komi-comment-design-v17.css'];
const scripts=['komi-shop-icons.js','komi-shop-reactions.js','komi-shop-catalog.js','komi-comments.js','komi-shop-v3.js','komi-premium-store.js','anicoin.js'];
const html='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'+
 styles.map(f=>'<link rel="stylesheet" href="/'+f+'">').join('')+
 '<body class="komi-media-hub"><main id="mainContainer"></main>'+
 scripts.map(f=>'<script src="/'+f+'"></script>').join('')+'</body></html>';

async function mount(browser,width){
 const page=await browser.newPage({viewport:{width,height:940},reducedMotion:'no-preference',serviceWorkers:'block'});
 page.setDefaultTimeout(4500);
 const errors=[];page.on('pageerror',err=>errors.push(err.message));
 await page.route('**/*',route=>{
  const u=new URL(route.request().url()),f=u.pathname.slice(1);
  if(u.origin!==origin)return route.abort();
  if(u.pathname==='/shop')return route.fulfill({contentType:'text/html',body:html});
  const art=/^assets\/collection\/[a-z-]+\/[a-z-]+\.webp$/.test(f);
  if(!styles.includes(f)&&!scripts.includes(f)&&!art)return route.abort();
  return route.fulfill({path:path.join(root,f),contentType:art?'image/webp':f.endsWith('.css')?'text/css':'application/javascript'});
 });
 await page.goto(origin+'/shop');
 await page.evaluate(async()=>{
  window.currentUser=null;window.currentView='shop';
  let confirmPricing;
  window.releasePricing=()=>confirmPricing(window.KomiShopCatalog.profileEditionRevision);
  window.rpcCalls=[];
  window._supabase={rpc:async name=>{
   rpcCalls.push(name);
   if(name==='komi_shop_profile_editions_revision')return {data:await new Promise(resolve=>{confirmPricing=resolve;})};
   const c=window.KomiShopCatalog;
   return {data:name==='komi_shop_animated_revision'?c.animatedRevision:name==='komi_shop_frame_atelier_revision'?c.frameAtelierRevision:'20261129-amimagazin'};
  }};
  window.getMain=()=>document.getElementById('mainContainer');
  window.renderAniCoinShop(getMain());
 });
 return {page,errors};
}
test('profile editions surface only after pricing and have visibly distinct, accessible shop previews', {skip:!chromium,timeout:45000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  for(const width of [1440,390,320]){
   const {page,errors}=await mount(browser,width);
   const tile=id=>page.locator('[data-item-id="'+id+'"]');
   assert.equal(await tile('name_sunset_credits').count(),0);
   await page.evaluate(()=>window.releasePricing());
   await tile('name_sunset_credits').waitFor();
   assert.equal(await page.evaluate(()=>rpcCalls.filter(s=>s==='komi_shop_profile_editions_revision').length),1);
   const want=label=>page.locator('[data-v7-search]').fill(label);
   const shot=async (loc,name)=>{if(process.env.KOMI_V17_QA_DIR&&width!==320)await loc.screenshot({path:path.join(process.env.KOMI_V17_QA_DIR,name+'-'+width+'.png')});};
   const animation=loc=>loc.evaluate(el=>getComputedStyle(el).animationName);
   await want('Письмо сакуры');
   assert.equal(await animation(tile('name_sakura_letter').locator('.komi-store-name-sakura-letter')),'komi-edition-sakura-ink');
   await want('Чертёж');
   assert.match(await tile('name_blueprint').locator('.komi-store-name-blueprint').evaluate(el=>getComputedStyle(el).color),/184, 221, 255/);
   await want('Окно ночного поезда');
   const plate=tile('plate_train_window').locator('.komi-written-comment');
   assert.match(await plate.locator('.komi-written-body').innerText(),/тишины/);
   const train=await plate.evaluate(el=>getComputedStyle(el).borderInlineStartColor);
   await want('Заметка редактора');
   const note=tile('plate_editor_note').locator('.komi-written-comment');
   assert.match(await note.locator('.komi-written-body').innerText(),/титров/);
   assert.notEqual(train,await note.evaluate(el=>getComputedStyle(el).borderInlineStartColor));
   await shot(tile('plate_editor_note'),'comment');
   await want('Карта созвездий');
   const xp=tile('xp_star_chart').locator('progress');
   assert.match(await xp.evaluate(el=>getComputedStyle(el).getPropertyValue('--edition-xp-fill')),/radial-gradient/);
   await shot(tile('xp_star_chart'),'xp');
   await want('Полка коллекционера');
   assert.match(await tile('showcase_library_shelf').locator('.komi-shop-showcase-demo').evaluate(el=>getComputedStyle(el).backgroundImage),/linear-gradient/);
   await shot(tile('showcase_library_shelf'),'favorites');
   await want('Искры');
   const resting=tile('commentfx_sparkle').locator('.komi-fx-commentfx-sparkle .komi-react-glyph');
   assert.equal(await resting.textContent(),'✦');
   assert.equal(await resting.evaluate(el=>el.closest('[data-komi-fx-playing]')),null);
   assert.equal(await animation(resting),'none');
   await shot(tile('commentfx_sparkle'),'reaction');
   await tile('commentfx_sparkle').locator('[data-v3-try]').click();
   const replay=page.getByRole('button',{name:'Повторить анимацию: Искры'});
   assert.equal(await replay.isVisible(),true);
   await replay.click();
   assert.equal(await replay.getAttribute('data-komi-fx-playing')!=null,true);
   assert.equal(await resting.evaluate(el=>el.closest('[data-komi-fx-playing]')),null);
   await page.emulateMedia({reducedMotion:'reduce'});
   assert.equal(await animation(replay.locator('.komi-react-glyph')),'none');
   await page.waitForFunction(()=>!document.querySelector('#sv7CommentPreview [data-komi-fx-playing]'));
   await replay.click();
   assert.equal(await replay.getAttribute('data-komi-fx-playing'),null);
   await page.emulateMedia({reducedMotion:'no-preference'});
   if(width<=980)await page.locator('[data-sv14-close]').click();
   await want('Закатные титры');
   await tile('name_sunset_credits').locator('[data-v3-try]').click();
   const name=page.locator('#sv7ProfilePreview .komi-store-name-sunset-credits');
   assert.equal(await animation(name),'komi-edition-title-pan');
   assert.equal(await name.evaluate(el=>getComputedStyle(el).animationPlayState),'running');
   await page.emulateMedia({reducedMotion:'reduce'});
   assert.equal(await animation(name),'none');
   await page.emulateMedia({reducedMotion:'no-preference'});
   await page.evaluate(()=>KomiShopCatalog.setMotion('intensity','off'));
   assert.equal(await animation(name),'none');
   assert.equal(await name.evaluate(el=>getComputedStyle(el).webkitTextFillColor),'rgb(255, 211, 169)');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
   if(process.env.KOMI_V17_QA_DIR&&width!==320){
    if(width<=980)await page.locator('[data-sv14-close]').click();
    await want('');
    await page.screenshot({path:path.join(process.env.KOMI_V17_QA_DIR,'komi-'+width+'.png'),fullPage:false});
   }
   assert.deepEqual(errors,[]);await page.close();
  }
 }finally{await browser.close();}
});
test('equipped profile editions attach to real public profile hooks, keep favorites, and clear when switched', {skip:!chromium,timeout:20000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  const {page,errors}=await mount(browser,1440);
  await page.evaluate(async()=>{
   window.currentView='profile';
   window.KomiPremium={idForUsername:()=> 'buyer'};
   getMain().innerHTML='<section id="profile" class="komi-profile-premium-mono" data-profile-user="tester">'+
    '<div class="profile-header-card"><div class="profile-avatar-frame"></div><div class="profile-name-row"><b data-profile-field="display-name">Новый ник</b></div>'+
    '<div class="profile-xp-capsule"><div class="profile-xp-progress-track"><progress max="100" value="65"></progress></div></div>'+
    '<section class="komi-shop-favorite-showcase" data-komi-shop-showcase hidden><h3>Топ избранного</h3><div class="komi-shop-favorite-list">'+
    '<a data-komi-shop-favorite href="/anime/1"><span>Первый тайтл</span></a><a data-komi-shop-favorite href="/anime/2"><span>Второй тайтл</span></a></div></section></div></section>';
   window.equips={user_id:'buyer',name_id:'name_aurora_ink',xp_id:'xp_rainfall_meter',showcase_id:'showcase_neon_marquee'};
   KomiPremiumStore.setClient({from:()=>({select(){return this;},limit:async()=>({data:[equips]})})});
   await KomiPremiumStore.refresh();
  });
  const showcase=page.locator('.komi-shop-favorite-showcase');
  assert.equal(await showcase.getAttribute('aria-label'),'Неоновая афиша');
  assert.match(await showcase.evaluate(el=>getComputedStyle(el).backgroundImage),/radial-gradient/);
  assert.equal(await showcase.getByRole('link',{name:'Второй тайтл'}).getAttribute('href'),'/anime/2');
  assert.equal(await page.locator('[data-profile-field="display-name"].komi-store-name-aurora-ink').innerText(),'Новый ник');
  assert.match(await page.locator('.profile-xp-capsule progress').evaluate(el=>getComputedStyle(el).getPropertyValue('--edition-xp-fill')),/linear-gradient/);
  await page.evaluate(async()=>{window.equips={user_id:'buyer',name_id:'name_blueprint'};await KomiPremiumStore.refresh();});
  assert.equal(await page.locator('.komi-store-name-aurora-ink,.komi-store-xp-rainfall-meter,.komi-store-showcase-neon-marquee').count(),0);
  assert.equal(await showcase.isHidden(),true);
  assert.equal(await page.locator('[data-profile-field="display-name"].komi-store-name-blueprint').count(),1);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
