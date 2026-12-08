'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.join(__dirname,'..'),origin='https://komianime.online';
const css=['komi.production.css','komi-shop-v5.css','komi-shop-v6-goods.css','komi-collect-motion.css','cards-obsidian.css','komi-catalog-surfaces.css'];
const js=['komi-collect-motion.js','komi-collection.js','komi-shop-icons.js','komi-shop-reactions.js','komi-shop-catalog.js','komi-shop-v3.js'];
const fixture='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
 css.map(f=>'<link rel="stylesheet" href="/'+f+'">').join('')+
 '<body class="komi-media-hub"><header><span id="komiHeaderAniCoinValue"></span></header><main id="mainContainer"></main>'+
 js.map(f=>'<script src="/'+f+'"></script>').join('')+'</body>';
test('AniCoin storefront renders silver rarity and one accessible tabular balance while respecting reduced motion', {skip:!chromium,timeout:50000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
 try{
  for(const [width,touch,reduced] of [[320,true,false],[375,true,false],[390,true,false],[768,true,false],[1440,false,false],[1440,false,true]]){
   const page=await browser.newPage({viewport:{width,height:900},hasTouch:touch,reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
   page.setDefaultTimeout(3500);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(u.pathname==='/shop')return route.fulfill({contentType:'text/html',body:fixture});
    const file=u.pathname.slice(1),local=path.join(root,file);
    if(![...css,...js].includes(file)&&!/^assets\/[a-zA-Z0-9_/.\-]+$/.test(file))return route.abort();
    return fs.existsSync(local)&&fs.statSync(local).isFile()?route.fulfill({path:local}):route.abort();
   });
   await page.goto(origin+'/shop?shop_rarity=legendary');
   await page.evaluate(async()=>{
    window.currentView='shop';
    const catalog=KomiShopCatalog;
    await catalog.checkPricing({rpc:async name=>({data:name==='komi_shop_living_revision'?catalog.revision:name==='komi_shop_frame_atelier_revision'?catalog.frameAtelierRevision:catalog.animatedRevision})});
    window.renderShop=(balance,id='fixture')=>{
     const header=document.querySelector('#komiHeaderAniCoinValue');
     KomiCollectMotion.paintBalance(header,balance,id,'header');
     window.renderAniCoinShop=()=>KomiShopV3.render(document.querySelector('main'),{owner:id,store:id?{balance,owned:[]}:null,displayName:'Киноман'});
     window.renderAniCoinShop();
    };
    window.renderShop(997);
   });
   const wallet=page.locator('[data-shop-wallet]'),header=page.locator('#komiHeaderAniCoinValue');
   assert.ok(await page.evaluate(()=>Array.from(document.querySelectorAll('.sv3-item'),card=>
    card.querySelector('.sv3-unit-price strong').textContent===new Intl.NumberFormat('ru-RU').format(KomiShopCatalog.find(card.dataset.itemId).cost)).every(Boolean)));

   for(const counter of [wallet,header]){
    assert.equal(await counter.textContent(),'997');
    assert.match(await counter.evaluate(e=>getComputedStyle(e).fontVariantNumeric),/tabular-nums/);
    assert.equal(await counter.evaluate(e=>e.getAnimations().length),0);
   }
   const animated=await page.evaluate(()=>{
    renderShop(1006);
    return ['[data-shop-wallet]','#komiHeaderAniCoinValue'].map(s=>{
     const e=document.querySelector(s);
     return {count:e.getAnimations().length,text:e.textContent,children:e.childElementCount};
    });
   });
   const localized=new Intl.NumberFormat('ru-RU').format(1006);
   assert.deepEqual(animated,[0,1].map(()=>({count:reduced?0:1,text:localized,children:0})));
   await page.waitForFunction(()=>!document.querySelector('#komiHeaderAniCoinValue').getAnimations().length);
   assert.equal(await wallet.textContent(),localized);
   const legend=page.locator('.sv3-item[data-rarity="legendary"],.sv3-item[data-rarity="mythic"]').first();
   assert.ok(await legend.count());
   assert.equal(await legend.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(17, 17, 22)');
   await legend.scrollIntoViewIfNeeded();
   await legend.evaluate(e=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const geom=await legend.boundingBox(),pos=[geom.x+geom.width*.28,geom.y+geom.height*.63];
   if(touch)await legend.evaluate((e,[x,y])=>e.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'touch',clientX:x,clientY:y})),pos);
   else await page.mouse.move(...pos);
   if(!touch&&!reduced){
    await page.waitForFunction(el=>parseFloat(el.style.getPropertyValue('--kc-glare-x'))<40,await legend.elementHandle());
    assert.match(await legend.evaluate(el=>getComputedStyle(el,'::after').animationName),/kc-chrome-shift/);
    await page.waitForFunction(el=>parseFloat(getComputedStyle(el.querySelector('.kc-card-glare')).opacity)>.35,await legend.elementHandle());
   }else assert.equal(await legend.evaluate(el=>el.style.getPropertyValue('--kc-tilt-x')),'');
   assert.match(await legend.evaluate(el=>getComputedStyle(el,'::after').backgroundImage),/rgb\(115, 115, 115\)/);
   assert.equal(await legend.locator('.komi-tilt-foil').count(),0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal scrolling at '+width);
   await page.evaluate(()=>renderShop(654321));
   assert.equal((await wallet.textContent()).replace(/\s/g,''),'654321');
   assert.equal(await wallet.evaluate(el=>el.scrollWidth<=el.closest('.sv3-balance').clientWidth),true);
   await page.evaluate(()=>renderShop(62,'new-owner'));
   assert.equal(await header.textContent(),'62');
   assert.equal(await header.evaluate(e=>e.getAnimations().length),0);
   if(touch){
    const tile=page.locator('.sv3-item').first();
    await tile.scrollIntoViewIfNeeded();
    const art=tile.locator('[data-v3-try-art]');
    const id=await art.getAttribute('data-v3-try-art');
    await art.evaluate(el=>{
     const box=el.getBoundingClientRect();
     const emit=(name,dx,dy)=>el.dispatchEvent(new PointerEvent(name,{
      bubbles:true,pointerType:'touch',pointerId:4,isPrimary:true,clientX:box.left+20+dx,clientY:box.top+22+dy
     }));
     emit('pointerdown',0,0);
     emit('pointermove',1,30);
     if(el.closest('article').classList.contains('kc-touch-tilt'))throw Error('Vertical scrolling started a tilt');
     emit('pointermove',36,3);
    });
    await tile.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await tile.evaluate(el=>el.classList.contains('kc-touch-tilt')),true);
    await art.evaluate(el=>{
     el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerType:'touch',pointerId:4,isPrimary:true}));
     el.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
    });
    assert.deepEqual(await page.evaluate(()=>KomiShopV3.selected()),[]);
    await art.tap();
    assert.ok(await page.evaluate(id=>KomiShopV3.selected().includes(id),id), 'Artwork tap did not select ' + width);
    if(!await page.locator('[data-v3-reset]').isVisible())await page.locator('[data-v3-sheet]').click();
    await page.locator('[data-v3-reset]').click();
    assert.deepEqual(await page.evaluate(()=>KomiShopV3.selected()),[]);
   }
   assert.deepEqual(errors,[]);
   await page.close();
  }
 } finally {await browser.close();}
});
