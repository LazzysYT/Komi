/* Exercise the actual guest page and real routing. No purchases are sent. */
'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const {mkdir,writeFile}=require('node:fs/promises');
const origin=process.env.KOMI_TEST_URL||'http://127.0.0.1:8765/';
const entry=new URL('/#shop',origin).href;
async function verifyShopEntry(browser,width){
 const page=await browser.newPage({viewport:{width,height:860},reducedMotion:'reduce',serviceWorkers:'block'});
 let resumeApp;
 let appGate=new Promise(resolve=>{resumeApp=resolve;});
 try{
  await page.route('**/app-main.js?*',async route=>{await appGate;await route.continue();});
  // Static CI servers do not have Vercel's /shop rewrite.
  await page.route(url=>url.pathname==='/shop'&&!url.hash,async route=>{
   await route.fulfill({response:await route.fetch({url:new URL('/',origin).href})});
  });
  await page.goto(entry,{waitUntil:'commit'});
  const shell=page.locator('#shop.komi-static-shop');
  await shell.waitFor();
  // Resolve and measure in the same browser callback: storefront hydration
  // can replace #shop after a Playwright locator has already resolved.
  async function geometry(selector){
   const sample=await page.waitForFunction(selector=>{
    const el=document.querySelector(selector);
    const masthead=document.getElementById('komiMasthead');
    if(!el?.isConnected||!el.getClientRects().length||!masthead?.getClientRects().length)return false;
    return {
     gap:Math.round(el.getBoundingClientRect().top-masthead.getBoundingClientRect().bottom),
     top:el.getBoundingClientRect().top,y:scrollY,connected:el.isConnected,rects:el.getClientRects().length,
     margin:parseFloat(getComputedStyle(el).scrollMarginTop),
     padding:parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
     target:el.matches(':target')
    };
   },selector,{timeout:10000});
   try{return await sample.jsonValue();}finally{await sample.dispose();}
  }
  // Measure the actual URL entry without correcting its scroll from the test.
  const expectedMargin=width<=767?65:width<=990?112:80;
  await page.waitForFunction(expected=>parseFloat(getComputedStyle(document.getElementById('shop')).scrollMarginTop)===expected,expectedMargin);
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('komiMasthead')).position==='fixed');
  const before=await geometry('#shop.komi-static-shop');
  assertShopGap(before,expectedMargin);
  resumeApp();
  const hydrated='#shop.komi-shop-studio:not(.komi-static-shop)';
  assertShopGap(await geometry(hydrated),expectedMargin);
  appGate=new Promise(resolve=>{resumeApp=resolve;});
  await page.goto(new URL('/shop',origin).href,{waitUntil:'commit'});
  await shell.waitFor();
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('komiMasthead')).position==='fixed');
  const directFirst=await geometry('#shop.komi-static-shop');
  resumeApp();
  const direct=await geometry(hydrated);
  assert.equal(direct.target,false);
  assert.equal(direct.margin,0,JSON.stringify(direct));
  assert.equal(direct.gap,68,JSON.stringify(direct));
  assert.equal(directFirst.gap,direct.gap,JSON.stringify({first:directFirst,hydrated:direct}));
  console.log('PASS '+width+'px: legacy #shop and direct /shop maintain the same geometry from first paint');
 }finally{resumeApp();await page.close();}
}
function assertShopGap(geometry,expectedMargin){
 assert.equal(geometry.padding,0,JSON.stringify(geometry));
 assert.equal(geometry.margin,expectedMargin,JSON.stringify(geometry));
 assert.ok(Math.abs(geometry.gap-10)<=1,JSON.stringify(geometry));
}
const expectedIds=['title_gojo_infinity','title_tanjiro_current','title_frieren_bloom','frame_ghoul_seal','name_mangaka_ink','xp_story_rhythm','showcase_personal_cinema'];
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  for(const width of [320,375,390,768,850,1440,1536]) await verifyShopEntry(browser,width);
  for(const width of [1536,390]){
   const page=await browser.newPage({viewport:{width,height:860},reducedMotion:'reduce',serviceWorkers:'block'});
   const writes=[];
   await page.route('**/rest/v1/rpc/**',async route=>{
    const rpc=new URL(route.request().url()).pathname.split('/').at(-1);let args={};try{args=route.request().postDataJSON()||{};}catch{}
    if(rpc==='komi_shop_cart_buy_equip'||(['komi_premium_store','komi_shop_gifts','komi_shop_booster','komi_anicoin'].includes(rpc)&&args.p_action!=='read')){writes.push(rpc);return route.abort();}
    return route.continue();
   });
   await page.goto(entry,{waitUntil:'domcontentloaded'});
   const shop=page.locator('#shop.komi-shop-studio:not(.komi-static-shop)');
   await shop.waitFor({timeout:20000});
   const sample=await page.waitForFunction(()=>{
    const node=document.querySelector('#shop.komi-shop-studio:not(.komi-static-shop)');
    if(!node?.isConnected||!node.getClientRects().length)return false;
    const masthead=document.getElementById('komiMasthead');
    const main=document.getElementById('mainContainer');
    const root=document.documentElement;
    const shopBox=node.getBoundingClientRect(),mastheadBox=masthead.getBoundingClientRect();
    return {
     route:location.pathname+location.hash,width:innerWidth,height:innerHeight,scrollY,
     readyState:document.readyState,fonts:document.fonts.status,connected:node.isConnected,rects:node.getClientRects().length,
     shopTop:shopBox.top,mastheadTop:mastheadBox.top,mastheadBottom:mastheadBox.bottom,
     mastheadPosition:getComputedStyle(masthead).position,
     gap:shopBox.top-mastheadBox.bottom,bodyClass:document.body.className,
     shopRoute:root.dataset.komiShopRoute,mainPaddingTop:getComputedStyle(main).paddingTop,
     scrollPaddingTop:getComputedStyle(root).scrollPaddingTop,
     shopScrollMarginTop:getComputedStyle(node).scrollMarginTop,
     anchorTarget:node.matches(':target'),
    };
   },undefined,{timeout:10000});
   const geometry=await sample.jsonValue();
   await sample.dispose();
   const hasClearance=geometry.shopTop>=geometry.mastheadBottom-1;
   if(geometry.mastheadPosition!=='fixed'||!hasClearance){
    // Keep the first measurement: a later screenshot may already show a settled page.
    const result='browser-test-results/shop-masthead-'+width;
    try{
     await mkdir('browser-test-results',{recursive:true});
     await writeFile(result+'.json',JSON.stringify(geometry,null,2)+'\n');
     await page.screenshot({path:result+'.png',timeout:3000});
    }catch(error){
     console.warn('Could not save shop masthead artifacts:',error.message);
    }
   }
   assert.equal(geometry.mastheadPosition,'fixed',JSON.stringify(geometry));
   assert.ok(hasClearance,
     'The fixed masthead reserves room for the storefront tools: '+JSON.stringify(geometry));
   const cards=shop.locator('.sv3-item'),initialCount=width<=767?12:24;
   const available=await page.evaluate(()=>{
    const c=window.KomiShopCatalog;
    return c.items.filter(item=>!item.setPiece&&c.isOnSale(item.id)).map(item=>item.id);
   });
   assert.equal(await cards.count(),initialCount);
   assert.equal(await shop.locator('.sv12-gallery').count(),0,'no gallery in the general catalog');
   assert.equal(await shop.locator('[data-v7-category-select]').count(),1);
   for(const id of expectedIds)assert.ok(available.includes(id),id+' stays on sale');
   assert.ok(await shop.locator('.sv3-item:not([data-item-type="title"])').count()>=4);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const chooseCategory=async value=>{
    if(width<=767)await shop.getByLabel('Категория товаров').selectOption(value);
    else await shop.locator('[data-sv14-category="'+value+'"]').click();
   };
   await chooseCategory('title');
   assert.equal(await shop.locator('.sv12-gallery').count(),1,'gallery is shown in Titles');
   assert.equal(await shop.locator('.sv3-item:not([data-item-type="title"])').count(),0);
   await chooseCategory('all');
   assert.equal(await cards.count(),initialCount);
   assert.equal(await shop.locator('.sv12-gallery').count(),0);
   await shop.locator('[data-v7-more]').click();
   assert.equal(await cards.count(),Math.min(width<=767?24:48,available.length));
   const visible=await cards.evaluateAll(nodes=>nodes.map(node=>node.dataset.itemId));
   assert.equal(new Set(visible).size,visible.length,'load more does not duplicate cards');
   assert.equal(await shop.locator('.sv12-gallery').count(),0);
   const search=shop.locator('[data-v7-search]');
   // New cosmetics can move existing items below the first two pages, but the
   // customer must still be able to find and preview every prior product.
   for(const id of [...expectedIds,...(available.includes('frame_torii')?['frame_torii']:[])]){
    const label=await page.evaluate(x=>window.KomiShopCatalog.find(x).label,id);
    await search.fill(label);
    const previous=shop.locator('[data-item-id="'+id+'"]');
    assert.equal(await previous.count(),1,id);
    assert.equal(await previous.locator('[data-v3-try]').isVisible(),true,id);
   }
   await search.fill('ронИн');
   assert.equal(await cards.count(),1);
   assert.equal(await cards.first().getAttribute('data-item-id'),'title_moon_ronin');
   await cards.first().locator('[data-v3-try]').click();
   assert.deepEqual(await page.evaluate(()=>window.KomiShopV3.selected()),['title_moon_ronin']);
   assert.equal(await shop.locator('.sv3-fitting [data-komi-title-id="title_moon_ronin"]').evaluate(n=>getComputedStyle(n,'::after').animationName),'none');
   const sheetClose = shop.locator('button[data-v3-sheet][aria-expanded="true"]:visible');
   if (await sheetClose.count()) await sheetClose.click();
   await shop.locator('[data-v7-view="owned"]').click();
   assert.equal(await cards.count(),0);
   assert.match(await shop.locator('.sv3-no-results').textContent(),/Войди/);
   assert.deepEqual(writes,[]);
   await page.close();
   console.log('PASS '+width+'px: real mixed shop, search, pagination, fitting, guest inventory');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
