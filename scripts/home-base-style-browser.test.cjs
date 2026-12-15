'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),origin='https://home-css.test';
const built=fs.existsSync(path.join(root,'komi.first-paint.css'));
test('home avoids a second base CSS cascade until an interaction or SPA navigation',{skip:!built,timeout:45000},async()=>{
  const browser=await chromium.launch({executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
  try{
    for(const width of [390,1440]){
      const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
      page.setDefaultTimeout(7000);
      await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin)return route.abort();
        if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
        const file=path.resolve(root,['/','/catalog'].includes(url.pathname)?'index.html':url.pathname.slice(1));
        if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});
        return route.fulfill({path:file});
      });
      let collectionLoads=0;
      page.on('request',request=>{if(new URL(request.url()).pathname==='/komi-collection.js')collectionLoads++;});
      await page.goto(origin,{waitUntil:'load'});
      assert.equal(collectionLoads,0,'homepage should not load the collection renderer');
      const state=()=>page.evaluate(()=>{
        const base=document.querySelector('link[data-komi-deferred-style="base"]');
        return {media:base?.media,loaded:Boolean(base?.sheet),first:Boolean(document.querySelector('[data-komi-first-paint]'))};
      });
      assert.deepEqual(await state(),{media:'print',loaded:true,first:true});
      const styles=()=>page.evaluate(()=>Object.fromEntries(
        ['shop','cosmetics','editions','profile','display','motion','watch'].map(key=>
          [key,document.querySelector('link[data-komi-deferred-style="'+key+'"]')?.media])));
      assert.deepEqual(await styles(),{shop:'print',cosmetics:'print',editions:'print',profile:'print',display:'print',motion:'all',watch:'print'});
      const home=page.locator('.komi-home-hero');
      await home.waitFor();
      assert.equal(await page.locator('link[href^="/komi-watch-shared-cards.css"]').evaluate(link=>!!link.sheet),true);
      const box=await home.boundingBox();
      assert.ok(box.width>320 && box.height>230);
      const button=page.locator('#komiJourneyAccount');
      await button.click();
      await page.locator('#komiQuickAccess[open]').waitFor();
      assert.deepEqual(await state(),{media:'all',loaded:true,first:false});
      assert.deepEqual(await styles(),{shop:'all',cosmetics:'all',editions:'all',profile:'all',display:'all',motion:'all',watch:'all'});
      const after=await home.boundingBox();
      assert.equal(box.width,after.width);
      await page.keyboard.press('Escape');
      await page.getByRole('navigation',{name:'Основная навигация',exact:true}).getByRole('link',{name:'Каталог',exact:true}).click();
      await page.waitForURL(origin+'/catalog');
      assert.equal(await state().then(x=>x.media),'all');
      await page.goto(origin+'/catalog',{waitUntil:'load'});
      assert.equal(await state().then(x=>x.media),'all');
      await page.locator('#komiJourneyAccount').click();
      await page.locator('#komiQuickAccess').getByRole('link',{name:'Коллекции и паки',exact:true}).click();
      await page.locator('#mainContainer .kc-page').waitFor();
      assert.equal(collectionLoads,1,'the collection renderer loads once when opened');
      await page.close();
    }
  }finally{await browser.close();}
});

test('daily SSR uses only critical base CSS until real input',{skip:!built,timeout:45000},async()=>{
  const html=require('../api/home.js').renderDailyHome(fs.readFileSync(path.join(root,'index.html'),'utf8'));
  assert.match(html,/data-komi-home-base-href="\/komi\.production\.css[^"]*"/);
  assert.match(html,/<noscript><link rel="stylesheet" href="\/komi\.production\.css/);
  const browser=await chromium.launch({executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
  try{
    for(const earlyIntent of [false,true]){
      const page=await browser.newPage({viewport:{width:375,height:823},reducedMotion:'reduce'});
      const state=()=>page.evaluate(()=>{
        const base=document.querySelector('link[data-komi-deferred-style="base"]');
        return {held:!!base?.dataset.komiHomeBaseHref,media:base?.media,
          critical:!!document.querySelector('[data-komi-first-paint]')};
      });
      let releaseHero;
      const waitForHero=new Promise(resolve=>{releaseHero=resolve;});
      try{
        await page.route('**/*',async route=>{
          const {origin:requestOrigin,pathname}=new URL(route.request().url());
          if(requestOrigin!==origin)return route.abort();
          if(pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
          if(pathname.startsWith('/api/'))return route.fulfill({json:[]});
          if(pathname.startsWith('/assets/hero/daily/'))await waitForHero;
          const file=path.resolve(root,pathname.slice(1));
          if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});
          return route.fulfill({path:file});
        });
        await page.goto(origin,{waitUntil:'domcontentloaded'});
        assert.deepEqual(await state(),{held:true,media:'print',critical:true});
        const cosmetics=page.locator('link[data-komi-deferred-style="living"]');
        assert.equal(await cosmetics.getAttribute('href'),null);
        if(earlyIntent){
          await page.keyboard.press('Tab');
          assert.match(await cosmetics.getAttribute('href'), /^\/komi-living-profile\.css/);
        }else {
          releaseHero();
          await page.locator('.komi-home-hero').waitFor();
          await page.evaluate(()=>window.KomiHeroDaily.firstImage?.promise);
          assert.deepEqual(await state(),{held:true,media:'print',critical:true});
          await page.keyboard.press('Tab');
        }
        await page.waitForFunction(()=>!!document.querySelector('link[data-komi-deferred-style="base"]')?.sheet);
        assert.deepEqual(await state(),{held:false,media:'all',critical:false});
        releaseHero();
        await page.locator('.komi-home-hero').waitFor();
      }finally{releaseHero();await page.close();}
    }
  }finally{await browser.close();}
});
