'use strict';
// Actual Chromium QA of the current checkout, with synthetic catalog/episode data.
// External services are mocked; no production account or payment operations.
const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const root=path.resolve(__dirname,'..');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.json':'application/json'};
const globalHeaders=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8')).headers
 .find(rule=>rule.source==='/(.*)'&&!rule.has&&!rule.missing)?.headers;
const csp=globalHeaders?.find(header=>header.key==='Content-Security-Policy')?.value;
assert.equal(typeof csp,'string','The global production CSP must be applied to the browser fixture');
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 const pathname=url.pathname;
 if(pathname.startsWith('/api/')){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({embedEnabled:false}));}
 const titleRoute=/^\/anime\/(\d+)$/.exec(pathname);
 if(titleRoute){
  res.writeHead(200,{'Content-Type':types['.html'],'Content-Security-Policy':csp,'Cache-Control':'no-store'});
  return res.end('<!doctype html><meta charset="utf-8"><meta name="komi-anime-id" content="'+titleRoute[1]+'">'+
    '<h1>Карточка тестового аниме</h1><a class="action primary" href="/anime/'+titleRoute[1]+'#player">Смотреть онлайн</a>'+
    '<script defer src="/anime-watch-bridge.js"></script>');
 }
 const route=['/','/catalog','/shop','/profile','/partners','/collection','/packs'].includes(pathname)?'/index.html':pathname;
 const file=path.resolve(root,'.'+route);
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Security-Policy':csp,'Cache-Control':'no-store'});
 fs.createReadStream(file).pipe(res);
});
const rows=Array.from({length:48},(_,i)=>({shikimori_id:900001+i,updated_at:'2026-11-20T00:00:00Z',data:{title:'QA Test '+(i+1),originalTitle:'QA Test '+(i+1),poster:'https://qa-media.invalid/poster.svg',year:'2026',type:'Сериал',genres:['Экшен'],shikiRating:8,episodeCount:2,syncStatus:'synced',desc:'Synthetic QA fixture'}}));
const episodes=[1,2].map(number=>({number,season:1,title:'Fixture '+number,preview:'https://qa-media.invalid/frame'+number+'.svg',duration:18,sources:{'Тест A':'https://qa-media.invalid/a.mp4','Тест B':'https://qa-media.invalid/b.mp4'}}));
const json=(route,body)=>route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'content-range'},body:JSON.stringify(body)});
async function installFixtures(context,origin){
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===origin) return route.continue();
  if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('@supabase/supabase-js@'))return process.env.KOMI_TEST_SUPABASE_SDK ? route.fulfill({path:process.env.KOMI_TEST_SUPABASE_SDK,contentType:'application/javascript'}) : route.continue();
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'}});
  if(url.hostname.endsWith('.supabase.co')){
   if(url.pathname.endsWith('/komi_catalog_cards')){
    const gt=Number((url.searchParams.get('shikimori_id')||'').replace('gt.',''))||0;
    const data=rows.filter(x=>x.shikimori_id>gt);
    return json(route,data);
   }
   if(url.pathname.endsWith('/anime_catalog')){
    const id=Number((url.searchParams.get('shikimori_id')||'').replace('eq.',''));
    const row=rows.find(x=>x.shikimori_id===id)||rows[0];
    return json(route,{data:{...row.data,episodes}});
   }
   return json(route,[]);
  }
  if(url.hostname==='qa-media.invalid'){
   if(url.pathname.endsWith('.mp4')){
    const media=fs.readFileSync(process.env.KOMI_QA_VIDEO);
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers().range||'');
    const headers={'access-control-allow-origin':'*','accept-ranges':'bytes'};
    if(!range)return route.fulfill({status:200,contentType:'video/mp4',body:media,headers});
    const start=Number(range[1]),end=range[2]?Math.min(Number(range[2]),media.length-1):media.length-1;
    return route.fulfill({status:206,contentType:'video/mp4',body:media.subarray(start,end+1),
      headers:{...headers,'content-range':'bytes '+start+'-'+end+'/'+media.length}});
   }
   const color=url.pathname.includes('frame2')?'#2964ae':'#a44949';
   return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="'+color+'"/></svg>'});
  }
  if(url.hostname==='graphql.anilist.co')return json(route,{data:{Page:{airingSchedules:[],pageInfo:{hasNextPage:false}}}});
  if(req.resourceType()==='image')return route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="480"><rect width="320" height="480" fill="#333"/></svg>'});
  return route.abort();
 });
}
async function run(){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 const failures=[];
 try{
  for(const [name,options] of [['desktop',{viewport:{width:1440,height:900}}],['mobile-390',{...devices['iPhone 13']}],['mobile-320',{viewport:{width:320,height:690},isMobile:true,hasTouch:true,deviceScaleFactor:2}]]){
   const context=await browser.newContext({...options,serviceWorkers:'block'});
   await installFixtures(context,origin);
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   try{
    await page.goto(origin+'/catalog',{waitUntil:'domcontentloaded'});
    const card=page.locator('.komi-catalog-card[data-komi-anime-id="900001"]').first();
    await card.waitFor({state:'visible',timeout:45000});
    assert.equal(await page.locator('main:visible').count(),1,'Only the catalog is visible before playback opens');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true,'catalog horizontal overflow');
    // Exercise the real browser DOM, independent of network or media fixtures.
    const reconcile = await page.evaluate(()=>{
      const host=document.createElement('div');
      const markup=(sections)=>'<div class="komi-home-discovery">'+sections.map(([id,body])=>'<section id="'+id+'">'+body+'</section>').join('')+'</div>';
      const api=window.KomiHomeDiscovery;
      api.patch(host,markup([['hero','Public'],['history','Owner A'],['catalog','<button>Open</button>']]),'A');
      const home=host.firstElementChild, hero=home.children[0], history=home.children[1], catalog=home.children[2];
      catalog.dataset.qa='retained';
      api.patch(host,markup([['hero','Public'],['history','Updated A'],['catalog','<button>Open</button>'],['new','Added']]),'A');
      const same=host.firstElementChild===home&&home.children[0]===hero&&home.children[2]===catalog&&catalog.dataset.qa==='retained';
      const updated=home.children[1]!==history&&home.children[1].textContent==='Updated A';
      api.patch(host,markup([['hero','Public'],['history','Owner B'],['catalog','<button>Open</button>']]),'B');
      const isolated=host.firstElementChild!==home&&host.querySelector('#history').textContent==='Owner B'&&!host.querySelector('[data-qa]');
      const privatePublic=(privateText)=>'<div class="komi-home-discovery komi-home-storefront">'+
        '<section class="komi-home-continue">'+privateText+'</section>'+
        '<section class="komi-home-popular"><img src="/anime-artwork.svg"></section>'+
        '<section class="new-private-widget">Same markup, private state</section></div>';
      const test=document.createElement('div');
      api.patch(test,privatePublic('A'), 'A', {retainPublic:true});
      const a=test.querySelector('.komi-home-continue');
      const publicImg=test.querySelector('.komi-home-popular img');
      const privateWidget=test.querySelector('.new-private-widget');
      api.patch(test,privatePublic('B'), 'B', {retainPublic:true});
      const publicOnly=test.querySelector('.komi-home-popular img')===publicImg &&
        test.querySelector('.komi-home-continue').textContent==='B' &&
        test.querySelector('.komi-home-continue')!==a &&
        test.querySelector('.new-private-widget')!==privateWidget;
      return {same,updated,isolated,publicOnly};
    });
    assert.deepEqual(reconcile,{same:true,updated:true,isolated:true,publicOnly:true},'reuse unchanged DOM without crossing account boundary');

    if(name==='desktop') {
      const watch=card.getByRole('button',{name:'Смотреть: QA Test 1',exact:true});
      const poster=card.locator('a.komi-discovery-card');
      await card.hover();
      assert.equal(await watch.count(),0,'Hover leaves the poster clear');
      await page.keyboard.press('Tab');
      await poster.focus();
      await page.keyboard.press('Tab');
      assert.equal(await watch.evaluate(node=>document.activeElement===node),true,'Play remains keyboard-accessible');
      await page.keyboard.press('Enter');
    } else {
      const status=card.getByRole('button',{name:'Войти, чтобы добавить в список: QA Test 1',exact:true});
      await status.tap();
      await page.locator('#authModal.active').waitFor();
      assert.equal(await status.getAttribute('aria-expanded'),'false','A guest sees sign-in, not a private status menu');
      await page.locator('#authModal.active .komi-auth-close').click();
      assert.equal(await card.getByRole('button',{name:'Смотреть: QA Test 1',exact:true}).count(),0,'Touch leaves the poster clear');
      await card.locator('a.komi-discovery-card').tap();
      await page.waitForURL(origin+'/anime/900001');
      assert.equal(await page.getByRole('heading',{name:'Карточка тестового аниме'}).isVisible(),true);
      await page.getByRole('link',{name:'Смотреть онлайн',exact:true}).tap();
    }
    await page.locator('#watchModal.active').waitFor({state:'visible',timeout:20000});
    if (name.startsWith('mobile')) {
      await page.locator('#watchModal .komi-mobile-watch-episodes').click();
    }
    await page.locator('#watchModal.active .komi-episode-number').first().waitFor({state:'visible',timeout:20000});
    const thumbs=page.locator('#watchModal .komi-episode-thumb-image');
    await thumbs.first().waitFor({state:'visible'});
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('#watchModal .komi-episode-thumb-image')).filter(i=>i.complete&&i.naturalWidth>0).length>=2);
    const urls=await thumbs.evaluateAll(images=>images.map(i=>i.src));
    assert.equal(new Set(urls).size,2,'episode previews must be distinct');
    await page.locator('#watchModal .komi-episode-number[data-episode-number="2"]').click();
    if (name.startsWith('mobile')) {
      await page.locator('#watchModal .komi-mobile-watch-episodes').click();
    }
    await page.locator('#watchModal .komi-episode-number[data-episode-number="2"].active').waitFor();
    await page.locator('#watchModal .komi-episode-view-toggle [data-view="grid"]').click();
    assert.equal(await page.locator('#watchModal .komi-episode-number-grid').evaluate(el=>el.classList.contains('komi-episode-list')),false);
    await page.locator('#watchModal .komi-episode-view-toggle [data-view="list"]').click();
    await page.locator('#watchModal .komi-episode-thumb-image').first().waitFor({state:'visible'});
    if (name.startsWith('mobile')) await page.locator('#watchModal .komi-mobile-sheet-close').click();
    await page.evaluate(()=>history.replaceState(null,'','/anime/900001?season=1&episode=2#player'));
    await page.locator('#komiPrevEpisode').click();
    await page.waitForFunction(()=>new URL(location.href).searchParams.get('episode')==='1');
    await page.locator('#komiNextEpisode').click();
    await page.waitForFunction(()=>new URL(location.href).searchParams.get('episode')==='2');
    const consent=page.locator('#komiAllowUnverifiedSource');
    if(await consent.isVisible()){
      await consent.click();
      await page.waitForFunction(()=>!!document.querySelector('#watchModal video,#watchModal iframe'));
    }
    if(name==='desktop'){
      await page.waitForFunction(()=>document.querySelector('#animeVideoPlayer')?.komiRestored && document.querySelector('#animeVideoPlayer').duration>12);
      await page.locator('#animeVideoPlayer').evaluate(video=>{video.currentTime=7;});
      await page.waitForFunction(()=>getKomiProgress('900001')?.time>=6.9);
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>{
        const video=document.querySelector('#animeVideoPlayer');
        return video?.komiRestored && Math.abs(video.currentTime-7)<0.6;
      });
    }
    await page.evaluate(()=>{history.replaceState(null,'','/anime/900001?season=1&episode=999#player');return openWatchModal('900001',null,0,null,999);});
    await page.locator('#komiOpenEpisodeList').click();
    await page.waitForFunction(()=>!!document.querySelector('#watchModal .komi-episode-number')&&new URL(location.href).searchParams.get('episode')!=='999');
    await page.evaluate(()=>window.KomiMobileSheets?.close?.(false));
    await page.locator('#watchModal').getByRole('link',{name:'К карточке аниме'}).click();
    await page.waitForURL(origin+'/anime/900001');
    assert.equal(await page.getByRole('heading',{name:'Карточка тестового аниме'}).isVisible(),true);
    await page.goto(origin+'/#catalog',{waitUntil:'domcontentloaded'});
    await card.waitFor({state:'visible',timeout:45000});
    await page.goto(origin+'/shop',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>document.documentElement.dataset.komiShopRoute==='true');
    await page.goto(origin+'/packs',{waitUntil:'domcontentloaded'});
    await page.locator('.kc-page.kc-packs-page').waitFor({state:'visible',timeout:20000});
    await page.goto(origin+'/partners',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>typeof currentView!=='undefined'&&currentView==='partners');
    await page.goto(origin+'/profile',{waitUntil:'domcontentloaded'});
    const guestProfile=page.locator('#profile.komi-profile-guest');
    await guestProfile.waitFor({state:'visible',timeout:20000});
    assert.equal(await page.locator('#authModal.active').count(),0,
      'Guest profile waits for an explicit sign-in choice');
    await guestProfile.getByRole('button',{name:'Войти в профиль',exact:true}).click();
    await page.locator('#authModal.active').waitFor({state:'visible',timeout:20000});
    assert.deepEqual(errors,[],'uncaught browser errors');
    console.log('PASS '+name+' catalog, routes, episode switching, distinct previews, layout toggles, guest auth');
   }catch(e){failures.push(name+': '+e.message);console.error('FAIL '+name,e.stack);}
   finally{await context.close();}
  }
 }finally{await browser.close();server.close();}
 if(failures.length)throw Error(failures.join('\n'));
}
run().catch(e=>{console.error(e);process.exitCode=1;server.close();});
