'use strict';
const {test} = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(__dirname,'..');
const origin = 'https://komi-editorial.test';
const image='/assets/hero/daily/61316-f7StpjhGI5xdIecti2jQkQY38ov.webp';
const sample=[
 {id:'990001',shikimoriId:990001,title:'Белый свет над городом',poster:origin+image,year:'2026',type:'tv',shikiRating:9.07,episodeCount:8,syncStatus:'synced',genres:['Экшен']},
 {id:'990002',shikimoriId:990002,title:'Без обложки',poster:'',year:'2026',type:'tv',shikiRating:8.32,episodeCount:2,syncStatus:'synced',genres:['Драма']}
];
test('editorial hero and cards preserve navigation, quick actions and artwork on desktop and touch', {timeout:60000},async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
 try{
 for (const [width,hasTouch,reducedMotion] of [[1440,false,'no-preference'],[390,true,'reduce']]){
  const p=await b.newPage({viewport:{width,height:930},hasTouch,reducedMotion});
  p.setDefaultTimeout(7500);
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==origin) return r.abort();
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:[]});
   if(u.pathname.startsWith('/anime/'))return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Тайтл</title><h1>Информация об аниме</h1>'});
   const rel=['/','/catalog'].includes(u.pathname)?'index.html':u.pathname.slice(1);
   const f=path.resolve(root,rel);
   if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()) return r.fulfill({status:404});
   return r.fulfill({path:f});
  });
  await p.goto(origin,{waitUntil:'load'});
  await p.evaluate(items=>{
   const originals=window.KomiHomeSeed;
   animeList=[...originals.map(a=>({...a,syncStatus:'synced'})),...items];
   komiHomeCatalogReady=true;
   catalogInitialLoadComplete=true;
   komiStartupHomeCommitted=true;
   ++komiCatalogRevision;
   render();
   window.chosen=null;
   window.setAnimeStatus=(animeId,status)=>{window.chosen={animeId,status};};
  },sample);
  const nav=p.getByRole('navigation',{name:'Основная навигация'});
  a.equal(await nav.locator(':scope > :is(a,button) > svg').count(),5);
  const navBox=await nav.boundingBox();
  if(hasTouch){ a.ok(navBox.y>800,JSON.stringify(navBox)); a.ok(navBox.y+navBox.height>=929); }
  else a.ok(navBox.y<100);
  const hero=p.locator('#heroSlider');
  await hero.locator('.hero-slide.active').waitFor();
  a.equal(await hero.locator('.hero-slide').count(),5);
  a.equal(await hero.locator('[data-komi-hero-counter]').textContent(),'01 / 05');
  a.ok(await hero.locator('.hero-slide.active .hero-meta').evaluate(el=>!!(el.compareDocumentPosition(el.parentElement.querySelector('h2'))&Node.DOCUMENT_POSITION_FOLLOWING)));
  a.equal(await hero.locator('.hero-slide.active .line-clamp-3').count(),1);
  a.equal(await hero.locator('.hero-slide.active .komi-hub-description').evaluate(el=>getComputedStyle(el).webkitLineClamp),'3');
  a.equal(await hero.locator('[data-komi-quick-status]').count(),0);
  const heroToggle=hero.locator('.hero-slide.active [data-komi-quick-open]');
  await heroToggle.click();
  await hero.locator('.hero-slide.active [data-komi-quick-status="В планах"]').click();
  a.equal((await p.evaluate(()=>window.chosen)).status,'В планах');
  await p.mouse.move(1,1);
  await p.evaluate(()=>navigate('catalog'));
  const isekaiOptions=p.locator('select option').filter({hasText:/^Ис[еэ]кай$/});
  a.deepEqual(await isekaiOptions.allTextContents(),['Исекай']);

  const card=p.locator('.komi-editorial-card[data-komi-anime-id="990001"]');
  await card.waitFor();
  const thumb=card.locator('.komi-discovery-poster');
  const rect=await thumb.boundingBox();
  a.ok(Math.abs(rect.width/rect.height-2/3)<.015);
  a.equal(await card.locator('.komi-discovery-rating').textContent(),'★ 9.07');
  a.equal(await card.locator('.komi-discovery-copy small').textContent(),'2026 · 8 сер.');
  const missing=p.locator('.komi-editorial-card[data-komi-anime-id="990002"] img');
  await p.waitForFunction(()=>document.querySelector('.komi-editorial-card[data-komi-anime-id="990002"] img')?.dataset.komiPosterState==='fallback');
  a.ok((await missing.getAttribute('src')).endsWith('/anime-artwork.svg'));
  const panel=card.locator('.komi-motion-quick-panel');
  a.equal(await card.locator('[data-komi-quick-status], .komi-catalog-watch, [data-komi-quick-open]').count(),0);
  await p.mouse.move(1,1);
  await card.scrollIntoViewIfNeeded();
  await p.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.komi-editorial-card[data-komi-anime-id="990001"] .komi-motion-quick-panel')).opacity)===0);
  if(hasTouch) await card.getByRole('button',{name:'Действия: Белый свет над городом'}).tap();
  else await card.locator('a.komi-discovery-card').hover();
  const toggle=card.getByRole('button',{name:'В список: Белый свет над городом'});
  if(!hasTouch){
   // Pointer focus on the + must not hold the dark overlay after two presses.
   await toggle.dblclick();
   a.equal(await toggle.getAttribute('aria-expanded'),'false');
   await p.mouse.move(1,1);
   await p.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.komi-editorial-card[data-komi-anime-id="990001"] .komi-motion-quick-panel')).opacity)===0);
   await card.locator('a.komi-discovery-card').focus();
   await p.keyboard.press('Tab');
   a.equal(await panel.evaluate(el=>el.contains(document.activeElement)),true);
   await toggle.press('Enter');
  }else await toggle.click();
  a.equal(await card.locator('[data-komi-quick-status]').count(),3);
  await card.getByRole('button',{name:'Смотрю',exact:true}).click();
  a.equal(await card.locator('[data-komi-quick-status]').count(),0);
  a.deepEqual(await p.evaluate(()=>window.chosen),{animeId:'990001',status:'Смотрю'});
  await toggle.click();
  await p.keyboard.press('Escape');
  a.equal(await toggle.getAttribute('aria-expanded'),'false');
  a.equal(await toggle.evaluate(el=>el===document.activeElement),true);
  a.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(hasTouch) await card.locator('.komi-discovery-poster').tap();
  else await card.locator('a.komi-discovery-card').press('Enter');
  await p.waitForURL(origin+'/anime/990001');
  await p.close();
 }
 }finally{await b.close();}
});
