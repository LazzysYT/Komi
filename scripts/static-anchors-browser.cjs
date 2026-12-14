const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const base=process.env.KOMI_TEST_URL||'http://127.0.0.1:8765/';
const origin=new URL(base).origin;
const {staticCard}=require('./build-home-shell.cjs');
const core=require('../player-core.js');
const root=path.join(__dirname,'..');

(async()=>{
 const fallback=staticCard({id:101,title:'Тест без обложки',year:2026},core);
 assert.match(fallback,/<img[^>]*src="\/anime-artwork\.svg"[^>]*alt=""[^>]*data-komi-poster-state="fallback" aria-label="Постер недоступен"/);
 assert.doesNotMatch(fallback.replace(/<[^>]+>/g,''),/Постер недоступен/);
 const browser=await chromium.launch({headless:true});
 try {
  for(const width of [1440,390,375]){
   const context=await browser.newContext({viewport:{width,height:850},javaScriptEnabled:false});
   // Python's static CI server does not execute the catalog API. Require its
   // real rewrite, then use the local shell for native URL/query navigation;
   // catalog-seo.test.cjs separately verifies the API's rendered HTML.
   if (['localhost','127.0.0.1'].includes(new URL(base).hostname)) {
    const config=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8'));
    assert.ok(config.rewrites.some(rule=>rule.source==='/catalog'&&rule.destination==='/api/catalog'));
    await context.route(url=>url.origin===origin&&url.pathname==='/catalog',route=>
      route.fulfill({path:path.join(root,'index.html'),contentType:'text/html; charset=utf-8'}));
   }
   const page=await context.newPage();
   const response=await page.goto(base,{waitUntil:'domcontentloaded',timeout:30000});
   assert.ok(response?.ok());
   const storefront=page.locator('main#mainContainer > .komi-static-storefront');
   const recommendations=storefront.locator('#home-recommendations a.komi-discovery-card.komi-seo-card');
   const activeYear=storefront.locator('#home-current-year a.komi-discovery-card.komi-seo-card');
   assert.equal(await recommendations.count(),7,'The static recommendation shelf contains seven real titles');
   assert.equal(await activeYear.count(),5,'The static current-year shelf contains five real titles');
   const cards=recommendations.or(activeYear);
   assert.equal(await cards.count(),12,'Both static shelves contain twelve real titles');
   const recent=storefront.locator('.komi-home-updated');
   assert.equal(await recent.locator('[data-komi-anime-id]').count(),0,'Do not invent release dates in the static seed');
   assert.equal(await recent.getByRole('link',{name:'Все обновления'}).getAttribute('href'),'/catalog?collection=recent&sort=updated');
   const cardLinks=await cards.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')));
   assert.equal(new Set(cardLinks).size,12,'Static shelves must not repeat titles');
   for(const href of cardLinks) assert.match(href,/^\/anime\/[1-9][0-9]*$/);
   assert.equal(await cards.locator('img[width="240"][height="360"][loading="lazy"]').count(),12,
     'All static posters must reserve their 2:3 geometry and load lazily');
   assert.equal(await cards.locator('img[src^="https://"]:not([data-komi-poster-state="fallback"])').count(),12,
     'The released SSR shelves must have actual HTTPS covers, not placeholders');
   const metadata=await cards.locator('.komi-discovery-copy small').allTextContents();
   assert.ok(metadata.every(copy=>/^\d{4} · \S/.test(copy)&&!/\d{4}[А-Яа-я]|[А-Яа-я]\d+ сер\./.test(copy)),metadata.join('; '));
   assert.equal(await page.locator('#komiWatchEntry').getAttribute('aria-hidden'),'true');
   assert.equal(await page.locator('#komiWatchEntry').isVisible(),false);
   assert.ok(await page.locator('#notifDropdown').getAttribute('hidden')!==null);
   assert.equal(await page.locator('#komiFriendsDrawer').getAttribute('aria-hidden'),'true');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 2));
   assert.equal(await page.locator('#komiHeaderAniCoinValue').textContent(),'');
   assert.ok(await page.locator('#komiHeaderAniCoin').isHidden());
   assert.equal(await storefront.locator('[aria-busy="true"]').count(),0);
   assert.equal(await page.locator('main#mainContainer .komi-catalog-skeleton-card').count(),0);
   assert.equal(await page.locator('main#mainContainer .komi-catalog-skeleton-label').count(),0);
   assert.equal(await page.locator('main#mainContainer section#catalog').count(),0,
     'The full catalog must stay on its own route');
   assert.equal(await page.locator('main#mainContainer section#shop').count(),1);
   // Static first paint must deliver the ten new genre cards, not bulky selects.
   const moods=storefront.locator('.komi-home-genres-section a.komi-mood-card');
   assert.equal(await moods.count(),10,'Ten native mood links must work before JavaScript');
   assert.deepEqual(await moods.evaluateAll(nodes=>nodes.map(node=>node.dataset.komiMoodGenre)),
     ['Экшен','Романтика','Фэнтези','Повседневность','Драма','Комедия','Ужасы','Спорт','Исекай','Психологическое']);
   for(const mood of await moods.all()) {
    const href=new URL(await mood.getAttribute('href'),base);
    assert.equal(href.pathname,'/catalog');
    assert.equal(href.searchParams.get('genre'),await mood.getAttribute('data-komi-mood-genre'),
      'A native genre link must carry its chosen filter');
   }
   assert.equal(await page.locator('#komiStaticMoodTitle').textContent(),'Выбери настроение на вечер');
   assert.equal(await storefront.locator('select, .komi-catalog-tools, .komi-catalog-category-pills').count(),0);
   assert.equal(await page.locator('#komiHomeQuickFilters, #anime-grid').count(),0);
   const noJsLink=storefront.locator('footer a.komi-home-catalog-link');
   assert.equal(await noJsLink.count(),1,'The full catalog must remain reachable without JavaScript');
   assert.equal(await noJsLink.getAttribute('href'),'/catalog');
   assert.match(await page.locator('meta[name="komi-ui-revision"]').getAttribute('content'),
     /^20[0-9]{6}-[a-z0-9-]+$/,'The UI revision metadata must be present and versioned');
   assert.equal(await page.locator('aside.komi-side-nav:visible,.komi-mobile-bar:visible').count(),
     0,'An interactive rail must not cover static links without JavaScript');
   const socials=page.locator('nav[aria-label="Социальные сети Komi Anime"] a');
   assert.equal(await socials.count(),2);
   for(const link of await socials.all())assert.equal(await link.locator('svg path').count(),1);
   await storefront.locator('.komi-mood-card[data-komi-mood-genre="Экшен"]').click();
   assert.equal(new URL(page.url()).pathname,'/catalog');
   assert.equal(new URL(page.url()).searchParams.get('genre'),'Экшен',
     'The chosen genre survives native navigation with JavaScript disabled');
   await page.goto(base,{waitUntil:'domcontentloaded'});
   const genres=storefront.locator('#komiHomeFilters details');
   await genres.locator('summary').click();
   await genres.locator('a[data-komi-mood-genre="Экшен"]').click();
   assert.equal(new URL(page.url()).pathname,'/catalog');
   assert.equal(new URL(page.url()).searchParams.get('genre'),'Экшен',
     'The compact genre disclosure also works without JavaScript');
   await page.goto(base,{waitUntil:'domcontentloaded'});
   await page.locator('.komi-static-storefront footer .komi-home-catalog-link').click();
   assert.equal(new URL(page.url()).pathname,'/catalog');
   assert.equal(new URL(page.url()).search,'','The all-catalog link must not retain a genre');
   await page.goto(base+'#shop',{waitUntil:'domcontentloaded'});
   assert.equal(new URL(page.url()).hash,'#shop');
   const shopTop=await page.locator('main section#shop').evaluate(el=>el.getBoundingClientRect().top);
   assert.ok(shopTop>=-110&&shopTop<850,'Shop link must reach target: '+shopTop);
   console.log('PASS JS-disabled',width,'static recommendations, genre routes, social SVG and shop anchor');
   await context.close();
  }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
