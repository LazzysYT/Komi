'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const http=require('node:http');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.resolve(__dirname,'..');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp'};
const promise=()=>{let resolve;const wait=new Promise(r=>{resolve=r;});return {wait,resolve};};

test('direct shop first paint, timeout and a real retry work without auth or a full anime catalog',{skip:!chromium,timeout:30000},async()=>{
 const config=JSON.parse(await fs.readFile(path.join(root,'vercel.json'),'utf8'));
 const shop=config.rewrites.find(rule=>rule.source==='/shop'&&!rule.has);
 const localized=config.rewrites.find(rule=>rule.source==='/shop'&&rule.has);
 assert.equal(localized.destination,'/uk-index.html');
 assert.deepEqual(localized.has,[{type:'cookie',key:'komi_lang',value:'uk'}]);
 assert.equal(shop?.destination,'/index.html');
 const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const relative=url.pathname===shop.source?shop.destination:url.pathname==='/'?'/index.html':url.pathname;
  const file=path.resolve(root,'.'+relative);
  if(!file.startsWith(root+path.sep)||req.method!=='GET'){res.writeHead(404).end();return;}
  try{const data=await fs.readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'}).end(data);}
  catch{res.writeHead(404).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const entry=new URL('/shop?shop_q=ронин',origin).href;
 const homeSkeleton='.komi-boot-shell,.komi-home-entry-skeleton,.komi-home-skeleton,.komi-seo-fallback';
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
  for(const [width,height] of [[390,844],[1280,800]]){
   const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block'});
   let mode='deferred';
   let effectsRequests=0;
   const gate=promise(),started=promise();
   await page.clock.install();
   await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin||route.request().method()!=='GET')return route.abort();
    if(url.pathname==='/komi-profile-extras.js')effectsRequests++;
    if(url.pathname==='/anicoin.js'&&mode==='deferred'){started.resolve();await gate.wait;}
    if(url.pathname==='/komi-shop-catalog.js'&&mode==='fail')return route.abort();
    return route.continue();
   });
   await page.goto(entry,{waitUntil:'commit'});
   await started.wait;
   const staticShop=page.locator('#shop.komi-static-shop');
   const firstTitle=staticShop.getByRole('heading',{name:'Витрина',exact:true});
   await firstTitle.waitFor({state:'visible'});
   await firstTitle.evaluate(el=>{window.shopFirstHeading=el;});
   await staticShop.getByText('Предпросмотр оформления. Покупки и подарки здесь отключены.').waitFor();
   const initialMainBounds=await page.locator('#mainContainer').boundingBox();
   assert.equal(await staticShop.locator('.komi-shop-entry-card:visible').count(),6);
   assert.equal(await page.locator(':is('+homeSkeleton+'):visible').count(),0);
   assert.deepEqual(await page.locator('#mainContainer > :not(.komi-static-shop):visible').evaluateAll(nodes=>nodes.map(node=>({tag:node.tagName,id:node.id,className:node.className,style:getComputedStyle(node).display}))),[]);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(width===390){
    await page.clock.runFor(8100);
    await staticShop.getByText('Не удалось загрузить товары.').waitFor({state:'visible'});
    assert.equal(await staticShop.locator('.komi-shop-entry-card:visible').count(),0);
   }
   gate.resolve();
   const ready=page.locator('#shop.komi-shop-studio:not(.komi-static-shop)');
   await ready.locator('[data-item-id="title_moon_ronin"]').first().waitFor({state:'visible'});
   if(width===390){
    const mountedMainBounds=await page.locator('#mainContainer').boundingBox();
    assert.ok(Math.abs(initialMainBounds.x-mountedMainBounds.x)<=1);
    assert.ok(Math.abs(initialMainBounds.width-mountedMainBounds.width)<=1);
   }
   assert.equal(await ready.locator('.sv3-item').count(),1);
   assert.equal(await ready.getByRole('heading',{name:'Витрина',exact:true}).evaluate(el=>el===window.shopFirstHeading),true);
   mode='fail';
   await page.reload({waitUntil:'domcontentloaded'});
   await staticShop.getByText('Не удалось загрузить товары.').waitFor({state:'visible'});
   const retry=staticShop.getByRole('button',{name:'Повторить',exact:true});
   assert.equal(await retry.isVisible(),true);
   mode='normal';
   await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),retry.click()]);
   assert.equal(page.url(),entry);
   await ready.locator('[data-item-id="title_moon_ronin"]').first().waitFor({state:'visible'});
   assert.equal(effectsRequests,0);
   await ready.locator('.kpe-shop-loader > summary').press('Enter');
   const effects=ready.locator('.kpe-shop:not(.kpe-shop-loader)[open]');
   await effects.waitFor();
   assert.equal(effectsRequests,1);
   assert.equal(await effects.locator('summary').evaluate(el=>el===document.activeElement),true);
   const profileStyle=page.locator('link[data-komi-deferred-style="profile"]');
   const watchStyle=page.locator('link[data-komi-deferred-style="watch"]');
   assert.equal(await profileStyle.getAttribute('media'),'print');
   assert.equal(await watchStyle.getAttribute('media'),'print');
   await page.evaluate(()=>navigate('profile'));
   await page.waitForFunction(()=>document.querySelector('link[data-komi-deferred-style="profile"]').media==='all');
   assert.equal(await watchStyle.getAttribute('media'),'all');
   await page.close();
  }
 }finally{
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
 }
});

test('six-digit AniCoin balance fits the mobile shop masthead without covering tools',{skip:!chromium,timeout:35000},async()=>{
 const origin='https://shop-entry-geometry.test';
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  for(const [width,routePath] of [[320,'/shop'],[320,'/#shop'],[360,'/shop'],[375,'/shop']]){
   const page=await browser.newPage({viewport:{width,height:850},hasTouch:true,isMobile:true,reducedMotion:'reduce',serviceWorkers:'block'});
   try{
    await page.route('**/*',async route=>{
     const url=new URL(route.request().url());
     if(url.origin!==origin||route.request().method()!=='GET')return route.abort();
     const rel=url.pathname==='/'||url.pathname==='/shop'?'index.html':url.pathname.slice(1);
     const file=path.resolve(root,rel);
     if(!file.startsWith(root+path.sep))return route.abort();
     try{
      let body=await fs.readFile(file);
      // Vercel serves the daily homepage shell for /#shop: the fragment
      // isn't sent to the server. The direct /shop route still uses index.html.
      if(routePath==='/#shop' && url.pathname==='/')
       body=require('../api/home.js').renderDailyHome(body.toString('utf8'));
      return await route.fulfill({body,contentType:types[path.extname(file)]});
     }catch{return route.fulfill({status:404});}
    });
    await page.goto(origin+routePath,{waitUntil:'load'});
    assert.equal(await page.locator('html').getAttribute('data-komi-shop-route'),'true');
    if(routePath==='/#shop' && await page.locator('[data-komi-first-paint]').count())
     await page.waitForFunction(()=>!!document.querySelector('link[data-komi-deferred-style="base"]')?.sheet);
    const geometry=await page.evaluate(()=>{
     const wallet=document.querySelector('#komiHeaderAniCoin');
     const number=wallet.querySelector('#komiHeaderAniCoinValue');
     const nav=['#komiSearchTrigger','#komiTopFriends','#komiHeaderNotifications','#komiJourneyAccount'].map(key=>document.querySelector(key));
     // A fixture just for header geometry: no login, service or wallet writes.
     wallet.hidden=false;
     document.querySelector('#komiHeaderNotifications').hidden=false;
     number.textContent=new Intl.NumberFormat('ru-RU').format(999999);
     const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};
     const range=document.createRange();
     range.selectNodeContents(number);
     const text=range.getBoundingClientRect();
     const box=rect(number);
     return {shrink:getComputedStyle(wallet).flexShrink,whiteSpace:getComputedStyle(number).whiteSpace,full:text.width>0&&text.left>=box.left-.3&&text.right<=box.right+.3,
      text:{left:text.left,right:text.right},box,inside:document.documentElement.scrollWidth<=innerWidth,
      controls:[document.querySelector('#komiMasthead .komi-journey-brand'),wallet,...nav].map(rect)};
    });
    assert.equal(geometry.shrink,"0");
    assert.equal(geometry.whiteSpace,"nowrap");
    assert.ok(geometry.full,width+' '+routePath+' balance clipping: '+JSON.stringify(geometry));
    assert.ok(geometry.inside,width+' '+routePath+' horizontal overflow');
    for(const [index,control] of geometry.controls.entries()){
     assert.ok(control.left>=0&&control.right<=width&&control.right>control.left,JSON.stringify({width,routePath,index,control}));
     if(index>0)assert.ok(geometry.controls[index-1].right<=control.left+.3,JSON.stringify({width,routePath,index,controls:geometry.controls}));
    }
    if(width===320){
     await page.locator('#komiJourneyAccount').click();
     const account=page.locator('#komiQuickAccess[open]');
     await account.waitFor();
     assert.equal(await account.getByRole('link',{name:'Магазин AniCoin',exact:true}).isVisible(),true);
     await page.keyboard.press('Escape');
     await account.waitFor({state:'hidden'});
    }
   }finally{await page.close();}
  }
 }finally{await browser.close();}
});

test('shop keeps the shell while CSS is pending and never paints an unstyled product grid',{skip:!chromium,timeout:35000},async()=>{
 const origin='https://shop-style-entry.test';
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  // Test the ordinary styled transition, the network-order race and CSS failure separately.
  for(const mode of ['css-first','held','failed']){
   const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
   const cssGate=promise(),cssRequested=promise(),appGate=promise();
   try{
    await page.addInitScript(()=>{
     window.shopLayoutShifts=[];
     let firstProductFrame=false;
     const productGrid='#shop.komi-shop-studio:not(.komi-static-shop) .sv3-product-grid';
     const liveLayout='.sv3-layout,.sv3-product-grid,.sv3-item';
     new MutationObserver(()=>{
      const grid=document.querySelector(productGrid);
      if(firstProductFrame||!grid?.querySelector('.sv3-item'))return;
      firstProductFrame=true;
      const style=document.querySelector('link[data-komi-deferred-style="shop"]');
      const parent=grid.closest('.sv3-layout');
      window.shopFirstProductFrame={
       cssReady:!!style?.sheet&&style.media==='all',
       display:getComputedStyle(grid).display,
       columns:getComputedStyle(grid).gridTemplateColumns,
       marketWidth:parent.getBoundingClientRect().width,
       gridWidth:grid.getBoundingClientRect().width,
      };
     }).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
     new PerformanceObserver(list=>{
      for(const entry of list.getEntries()){
       if(entry.hadRecentInput)continue;
       const sources=entry.sources.map(({node,previousRect,currentRect})=>{
        const el=node?.nodeType===1?node:node?.parentElement;
        return {label:el?.id||String(el?.className||el?.nodeName||'(detached)'),
         liveGrid:!!el?.closest(liveLayout),before:previousRect.toJSON(),after:currentRect.toJSON()};
       });
       window.shopLayoutShifts.push({time:entry.startTime,value:entry.value,sources});
      }
     }).observe({type:'layout-shift',buffered:true});
    });
    await page.route('**/*',async route=>{
     const url=new URL(route.request().url());
     if(url.origin!==origin||route.request().method()!=='GET')return route.abort();
     const rel=url.pathname==='/shop'?'index.html':url.pathname.slice(1);
     if(rel==='komi-shop-v5.css'){
      cssRequested.resolve();
      if(mode!=='css-first')await cssGate.wait;
      if(mode==='failed')return route.abort();
     }
     if(rel==='app-main.js'&&mode==='css-first')await appGate.wait;
     const file=path.resolve(root,rel);
     if(!file.startsWith(root+path.sep))return route.abort();
     try{
      let body=await fs.readFile(file);
      if(mode==='css-first'&&rel==='index.html'){
       // Model an already available stylesheet: block the first composited
       // frame rather than accidentally testing another cold CSS transition.
       // Source selectors, script ordering and the real hydration stay intact.
       body=body.toString().replace(/<link[^>]+data-komi-deferred-style="(?:base|shop)"[^>]*>/g,
        tag=>tag.replace('media="print"','media="all"'));
      }
      return await route.fulfill({body,contentType:types[path.extname(file)]});
     }catch{return route.fulfill({status:404});}
    });
    await page.goto(origin+'/shop',{waitUntil:'commit'});
    await cssRequested.wait;
    const shell=page.locator('#shop.komi-static-shop');
    if(mode==='css-first'){
     await page.waitForFunction(()=>!!document.querySelector('link[data-komi-deferred-style="shop"]')?.sheet);
    }else{
     await page.waitForFunction(()=>document.readyState!=='loading'&&!!window.KomiShopV3);
    }
    await shell.getByRole('heading',{name:'Витрина'}).waitFor();
    assert.equal(await page.evaluate(()=>window.shopFirstProductFrame),undefined);
    assert.equal(await page.locator('#shop:not(.komi-static-shop) .sv3-item').count(),0);
    cssGate.resolve();appGate.resolve();
    if(mode==='failed'){
     await shell.getByRole('alert').getByText('Не удалось загрузить товары.').waitFor();
     await shell.getByRole('button',{name:'Повторить'}).waitFor();
     assert.equal(await page.evaluate(()=>window.shopFirstProductFrame),undefined);
     assert.equal(await page.locator('#shop:not(.komi-static-shop) .sv3-item').count(),0);
     continue;
    }
    await page.locator('#shop:not(.komi-static-shop) .sv3-item').first().waitFor();
    // Allow the observer to deliver the hydration frame, not just its DOM.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const {frame,shifts}=await page.evaluate(()=>({frame:shopFirstProductFrame,shifts:shopLayoutShifts}));
    assert.equal(frame.cssReady,true,JSON.stringify(frame));
    assert.equal(frame.display,'grid',JSON.stringify(frame));
    assert.match(frame.columns,/^[\d.]+px [\d.]+px$/,JSON.stringify(frame));
    assert.ok(Math.abs(frame.marketWidth-frame.gridWidth)<=1,JSON.stringify(frame));
    const cls=shifts.reduce((sum,{value,sources})=>{
     // With an artificial CSS hold, the static shell can get styled before
     // being replaced. Its title/reservations are not the live grid race.
     return sum+(mode==='css-first'||sources.some(source=>source.liveGrid)?value:0);
    },0);
    assert.ok(cls<.03,JSON.stringify({mode,cls,shifts}));
   }finally{cssGate.resolve();appGate.resolve();await page.close();}
  }
 }finally{await browser.close();}
});
