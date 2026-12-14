'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
let chromium;
try { ({chromium} = require('playwright')); } catch {}
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root,name),'utf8');

test('polished homepage clamps the full synopsis and keeps fallback and calendar usable at 320/375/390/768/1440', {skip:!chromium,timeout:25000}, async()=>{
  const origin='https://komi-polish.test';
  const scope={URL,Date};
  for (const file of ['anime-description.js','home-release-shelves.js','home-discovery.js'])
    vm.runInNewContext(read(file),scope,{filename:file});
  const ending='Контрольная фраза в самом конце полного синопсиса.';
  const full='Яхве и Ичиго Куросаки. '+('Длинная история о выборе и его последствиях. '.repeat(16))+ending;
  const anime={id:'60636',title:'Блич: Тысячелетняя кровавая война — Бедствие',year:2026,type:'tv',
    poster:origin+'/anime-artwork.svg',shikiRating:8.8,episodeCount:14,komiDetailsLoaded:true,desc:full};
  const now=new Date(2026,11,8,10).getTime();
  const home=scope.KomiHomeDiscovery.render({animeList:[anime],now,currentSlideIndex:0,
    year:a=>String(a.year),artwork:a=>a.poster,type:()=> 'Сериал',genres:()=>'<div class="komi-home-filter-row" role="group" aria-label="Жанры"><a class="komi-home-filter-pill" href="/catalog?genre=action">Экшен</a></div>',quickCollections:[['all','Все аниме'],['recent','Свежие серии'],['short','На один вечер'],['evening12','На один вечер (до 12 сер.)'],['movies','Фильмы'],['best','Высокая оценка']],renderCard:()=>''});
  const head=[...read('index.html').matchAll(/<link rel="stylesheet" href="\/([^"?]+)\?[^"]+"(?! media="print")[^>]*>/g)]
    .map(([,name])=>'<link rel="stylesheet" href="/'+name+'">').join('');
  const fixture='<section class="komi-home-storefront"><div class="komi-discovery-poster" style="width:105px;aspect-ratio:2/3">'+
    '<img src="/anime-artwork.svg" alt="" aria-label="Постер недоступен" data-komi-poster-state="fallback"><span class="komi-missing-cover" aria-hidden="true">Блич</span></div></section>';
  const body='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+head+
    '<body class="komi-media-hub"><main id="mainContainer">'+home+fixture+'</main></body></html>';
  const browser=await chromium.launch({executablePath:process.env.KOMI_CHROME || undefined});
  try {
    for (const width of [320,375,390,768,1440]) {
      const page=await browser.newPage({viewport:{width,height:950},reducedMotion:'reduce'});
      await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        if (url.origin!==origin) return route.abort();
        if (url.pathname==='/') return route.fulfill({contentType:'text/html',body});
        const file=path.join(root,url.pathname);
        return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.abort();
      });
      await page.goto(origin,{waitUntil:'load'});
      const description=page.locator('.hero-slide.active .komi-hub-description');
      assert.ok((await description.textContent()).endsWith(ending), 'the complete cleaned description remains in the DOM');
      const m=await description.evaluate(p=>{const s=getComputedStyle(p);return {clamp:s.webkitLineClamp,
        max:3*parseFloat(s.lineHeight)+2,height:p.getBoundingClientRect().height,scroll:p.scrollHeight,overflow:s.overflow};});
      assert.equal(m.clamp,'2',String(width)); assert.equal(m.overflow,'hidden');
      assert.ok(m.height<=m.max&&m.scroll>m.height, JSON.stringify({width,m}));
      const controls=await page.locator('#heroSlider .hero-slide.active .komi-hub-info').evaluateAll(nodes=>
        nodes.map(node=>({blur:getComputedStyle(node).backdropFilter,background:getComputedStyle(node).backgroundColor})));
      assert.ok(controls.length>0);
      assert.ok(controls.every(({blur,background})=>width<768 ? blur==='none' && background==='rgba(255, 255, 255, 0.11)' : blur.includes('blur(')),
        JSON.stringify({width,controls}));
      const tabs=page.locator('[aria-label="Подборки каталога"] .komi-home-filter-pill');
      assert.equal(await tabs.count(),5);
      const active=tabs.and(page.locator('[aria-pressed="true"]'));
      assert.equal(await active.count(),1);
      assert.equal(await active.innerText(),'Обновления');
      const tab=await active.evaluate(e=>({line:getComputedStyle(e).borderBottomWidth,color:getComputedStyle(e).borderBottomColor}));
      assert.deepEqual(tab,{line:'2px',color:'rgb(255, 255, 255)'});
      const genre=await page.locator('[aria-label="Жанры"] .komi-home-filter-pill').first().evaluate(e=>({font:getComputedStyle(e).fontSize,radius:getComputedStyle(e).borderRadius}));
      assert.equal(genre.font,'13px'); assert.notEqual(genre.radius,'0px');
      const notice=page.locator('#komiHomeUpcoming.komi-home-calendar-notice');
      assert.equal(await notice.getByRole('status').textContent(),'Расписание ближайших серий обновляется автоматически.');
      assert.ok((await notice.boundingBox()).height<=48);
      assert.equal(await notice.locator('button').count(),0);
      const poster=page.locator('.komi-discovery-poster');
      const styles=await poster.evaluate(e=>({content:getComputedStyle(e,'::before').content,
        imageOpacity:getComputedStyle(e.firstElementChild).opacity,background:getComputedStyle(e).backgroundColor}));
      assert.equal(styles.content,'none');
      assert.ok(await poster.locator('.komi-missing-cover').isVisible());
      assert.equal(styles.imageOpacity,'1'); assert.equal(styles.background,'rgb(17, 17, 22)');
      assert.equal(await poster.locator('img').getAttribute('alt'),'');
      assert.equal(await poster.locator('img').getAttribute('aria-label'),'Постер недоступен');
      assert.equal((await poster.textContent()).trim(),'Блич');
      const overflow=await page.evaluate(()=>({vw:innerWidth,sw:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('#mainContainer *')].map(el=>[el.tagName,typeof el.className==='string'?el.className:'',Math.round(el.getBoundingClientRect().right)]).filter(([, ,r])=>r>innerWidth+2).slice(0,9)}));
      assert.ok(overflow.sw<=width+1, JSON.stringify(overflow));
      await page.close();
    }
  } finally { await browser.close(); }
});

test('an offscreen shelf stays inert until it enters the viewport', {skip:!chromium,timeout:15000}, async()=>{
  const browser=await chromium.launch({executablePath:process.env.KOMI_CHROME || undefined});
  try {
    const page=await browser.newPage({viewport:{width:390,height:823}});
    await page.setContent('<style>body{margin:0}.spacer{height:900px}.komi-home-rail-pending{min-height:280px}</style>'+
      '<main><div class="spacer"></div><div id="winter-picks"><div class="komi-home-rail-pending" aria-busy="true">'+
      '<template data-komi-lazy-shelf><article data-card>Готовая карточка</article></template></div></div></main>');
    await page.addScriptTag({path:path.join(root,'home-discovery.js')});
    const start=await page.evaluate(async()=>{
      const main=document.querySelector('main');
      const shelf=main.querySelector('.komi-home-rail-pending');
      const initial=await new Promise(resolve=>{
        const observer=new IntersectionObserver(entries=>{observer.disconnect();resolve(entries[0].isIntersecting);});
        observer.observe(shelf);
        window.KomiHomeDiscovery.observeViewport(main);
      });
      return {initial,top:shelf.getBoundingClientRect().top,mounted:!!shelf.querySelector('[data-card]')};
    });
    assert.deepEqual(start,{initial:false,top:900,mounted:false});
    await page.evaluate(()=>scrollTo(0,150));
    await page.locator('[data-card]').waitFor({state:'visible'});
    assert.equal(await page.locator('.komi-home-rail-pending').count(),0);
    assert.equal(await page.locator('[aria-busy]').count(),0);
  } finally {await browser.close();}
});
