'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let chromium;
try { ({chromium} = require('playwright')); } catch {}
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');

test('the SSR filter bar stays compact, keyboard accessible and within the viewport', {skip:!chromium,timeout:25000}, async()=>{
  const html = read('index.html');
  const filters = html.match(/<section[^>]*id="komiHomeFilters"[\s\S]+?<\/section>/)?.[0];
  assert.ok(filters,'the actual index includes the same filter bar before hydration');
  const styles=[...html.matchAll(/<link rel="stylesheet" href="\/([^"?]+)\?[^"]+"(?! media="print")[^>]*>/g)]
    .map(([,name])=>'<link rel="stylesheet" href="/'+name+'">').join('');
  const body='<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+
    '<script defer src="/home-discovery.js"></script><body class="komi-media-hub"><div id="mainAppLayoutContainer"><main id="mainContainer">'+
    '<div class="komi-home-discovery komi-home-storefront">'+filters+
    '<button type="button" id="afterFilters">Дальше</button></div></main></div></body></html>';
  const browser=await chromium.launch({executablePath:process.env.KOMI_CHROME||undefined});
  const base='https://komi-filter-qa.test';
  try {
    for(const width of [375,768,1440,1920]){
      const page=await browser.newPage({viewport:{width,height:900}});
      await page.route(base+'/**',route=>{
        const u=new URL(route.request().url());
        if(u.pathname==='/') return route.fulfill({contentType:'text/html',body});
        if(u.pathname==='/catalog') return route.fulfill({contentType:'text/html',body:'<h1>Каталог</h1>'});
        const file=path.join(root,u.pathname);
        return fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.abort();
      });
      await page.route(url=>!url.href.startsWith(base),route=>route.abort());
      await page.goto(base);
      const menu=page.locator('.komi-home-genre-menu');
      const summary=menu.locator('summary');
      const genre=menu.locator('a[data-komi-mood-genre="Экшен"]');
      assert.equal(await genre.isVisible(),false);
      const heading = page.locator('#komiHomeFiltersTitle');
      const tabs = page.locator('[aria-label="Подборки каталога"] .komi-home-filter-pill');
      const y=box=>box.y+box.height/2;
      const rowBoxes={width,heading:await heading.boundingBox(),tab:await tabs.first().boundingBox(),summary:await summary.boundingBox()};
      assert.equal(await heading.count(),1);
      if(rowBoxes.heading) assert.ok(Math.abs(y(rowBoxes.heading)-y(rowBoxes.tab))<=4,JSON.stringify(rowBoxes));
      assert.ok(Math.abs(y(rowBoxes.summary)-y(rowBoxes.tab))<=4,JSON.stringify(rowBoxes));
      const scroller=page.locator('.komi-home-filter-scroll');
      const scroll=await scroller.evaluate(node=>({width:node.clientWidth,total:node.scrollWidth,bar:getComputedStyle(node).scrollbarWidth,
        pageWidth:document.documentElement.scrollWidth}));
      assert.equal(scroll.bar,'none');
      assert.ok(scroll.pageWidth<=width+1,JSON.stringify({width,scroll}));
      if(width>=1440) assert.ok(scroll.total<=scroll.width+1);
      if(width===375 && scroll.total>scroll.width){
        assert.ok(scroll.total>scroll.width);
        assert.ok(await scroller.evaluate(node=>{node.scrollTo({left:100,behavior:"instant"});return node.scrollLeft>0;}));
      }
      await summary.press('Enter');
      assert.equal(await genre.isVisible(),true);
      const popup=menu.locator('.komi-home-genre-options');
      const placement=await popup.evaluate(node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right,
        unobstructed:node.contains(document.elementFromPoint(r.x+r.width/2,r.y+10))};});
      assert.ok(placement.left>=0&&placement.right<=width+1&&placement.unobstructed,JSON.stringify({width,placement}));
      assert.equal(await menu.locator('a[data-komi-mood-genre]').count(),10);
      assert.equal(await menu.getByRole('button',{name:'Сбросить жанр'}).isDisabled(),true);
      await genre.focus();
      const preserved=await page.evaluate(()=>{
        const main=document.querySelector('main');
        const copy=main.firstElementChild.cloneNode(true);
        const disclosure=main.querySelector('.komi-home-genre-menu');
        const focused=document.activeElement;
        copy.querySelector('details').open=false;
        window.KomiHomeDiscovery.patch(main,copy.outerHTML,'',{retainPublic:true});
        return disclosure===main.querySelector('.komi-home-genre-menu')&&disclosure.open&&document.activeElement===focused;
      });
      assert.ok(preserved,'hydration adopts an already-open SSR disclosure without shifting focus');
      await page.evaluate(()=>window.KomiHomeDiscovery.syncGenreSelection(document.querySelector('main'),'Экшен'));
      assert.equal(await genre.getAttribute('aria-current'),'true');
      assert.equal(await summary.locator('[data-komi-home-genre-count]').textContent(),'1');
      assert.equal(await menu.getByRole('button',{name:'Сбросить жанр'}).isDisabled(),false);
      await genre.press('Escape');
      assert.equal(await genre.isVisible(),false);
      assert.ok(await summary.evaluate(e=>e===document.activeElement));
      await summary.click();
      await page.locator('#afterFilters').dispatchEvent('click');
      assert.equal(await genre.isVisible(),false);
      if(width===375){
        await summary.click();
        await Promise.all([page.waitForURL('**/catalog?genre=*'),genre.press('Enter')]);
        assert.equal(new URL(page.url()).searchParams.get('genre'),'Экшен');
      }
      await page.close();
    }
  } finally { await browser.close(); }
});
