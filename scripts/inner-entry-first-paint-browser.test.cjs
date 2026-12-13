'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.resolve(__dirname,'..');
const origin='https://inner-entry.test';

test('direct partners, collections and packs paint their own heading before the app, not the homepage', {skip:!chromium,timeout:20000}, async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try {
  for(const width of [375,1440]){
   const page=await browser.newPage({viewport:{width,height:850}});
   await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(route.request().resourceType()==='document')return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(root,'index.html'),'utf8')});
    if(u.pathname==='/komi-home-boot.js')return route.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(root,'komi-home-boot.js'),'utf8')});
    if(u.pathname.endsWith('.css') && fs.existsSync(path.join(root,u.pathname)))return route.fulfill({contentType:'text/css',body:fs.readFileSync(path.join(root,u.pathname),'utf8')});
    // Initial inline layout and the real boot script, before any app JS is available.
    return route.fulfill({status:204});
   });
   for(const [url,heading] of [['/partners','Партнёры Komi Anime'],['/collection','Коллекции и паки'],['/packs','Паки'],['/#packs','Паки']]) {
    await page.goto(origin+url,{waitUntil:'domcontentloaded'});
    assert.equal(await page.locator('#komiInnerEntry h1:visible').textContent(),heading,url);
    assert.equal(await page.locator('main h1:visible').count(),1,url);
    assert.equal(await page.locator('main .komi-static-storefront').isVisible(),false,url);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),url);
    await page.evaluate(name=>{const h=document.createElement('h1');h.textContent=name;document.getElementById('mainContainer').replaceChildren(h);},heading);
    assert.equal(await page.locator('main h1:visible').textContent(),heading,url);
   }
   await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
   await page.reload({waitUntil:'domcontentloaded'});
   assert.equal(await page.locator('#komiInnerEntry').isVisible(),false);
   assert.equal(await page.locator('html').getAttribute('data-komi-inner-entry'),null);
   const storefront=page.locator('#mainContainer > :is(.komi-static-storefront,.komi-home-storefront)');
   assert.equal(await storefront.count(),1,'Returning home leaves a single storefront');
   const hero=storefront.locator('.hero-slide.active .komi-hub-hero-art');
   assert.equal(await hero.count(),1,'The original SSR lead is mounted even while artwork is pending');
   assert.equal(await hero.getAttribute('decoding'),'sync');
   await page.close();
  }
 }finally{await browser.close();}
});
