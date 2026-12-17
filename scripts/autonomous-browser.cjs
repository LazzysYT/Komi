'use strict';
// Run from a clean deployment copy after VITE_SUPABASE_READONLY_OFF=true npm run build.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {chromium} = require('playwright');
const origin = 'https://komi.test';
const source = require('esbuild').transformSync(fs.readFileSync('middleware.ts','utf8'),
  {loader:'ts',format:'cjs'}).code;
function middleware(flag) {
  const mod = {exports:{}};
  vm.runInNewContext(source,{URL,Response,require,module:mod,process:{env:{VITE_SUPABASE_READONLY_OFF:flag}}});
  return mod.exports;
}
const {default:route,config} = middleware('true');
const rewrite = r => r.headers.get('x-middleware-rewrite');
const shell = '/catalog-reserve/index.html';
const request = path => new Request(origin+path,{headers:{cookie:'komi_lang=uk'}});
assert.equal(rewrite(middleware('false').default(request('/'))),origin+'/uk-index.html');
assert.equal(rewrite(middleware('false').default(request('/catalog'))),null);
for (const file of ['index','uk-index','admin-security','premium','uk-premium'])
  assert.equal(fs.readFileSync(file+'.html','utf8'),fs.readFileSync('.'+shell,'utf8'));
for (const path of ['/api/anime?id=58426','/api/catalog','/api/home-feed','/sitemap.xml']) {
  assert.ok(config.matcher.includes(path.split('?')[0]));
  assert.equal(route(request(path)).status,503);
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [375,1440]) {
      const context = await browser.newContext({viewport:{width,height:850},serviceWorkers:'block'});
      const bad = [], players = [], errors = [];
      context.on('request',req=>{
        const url = new URL(req.url());
        if (/(\.|^)supabase\.co$/.test(url.hostname) || url.pathname.startsWith('/api/')) bad.push(url.href);
      });
      await context.routeWebSocket(/.*/, ws=>{bad.push(ws.url());ws.close();});
      await context.route('**/*', async handler=>{
        const req = handler.request();
        const url = new URL(req.url());
        if (/(\.|^)supabase\.co$/.test(url.hostname))
          return handler.fulfill({status:402,json:{message:'quota'}});
        if (url.origin === 'https://kodikdb.com') {
          players.push(url.href);
          return handler.fulfill({contentType:'text/html',body:'Kodik fixture'});
        }
        if (req.resourceType()==='image' && /^shikimori\.(one|io|me)$/.test(url.hostname))
          return handler.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
        if (url.origin===origin) {
          if (url.pathname==='/catalog-reserve/') return handler.fulfill({path:'.'+shell});
          if (req.isNavigationRequest()) {
            const path = /^\/anime\/\d+$/.test(url.pathname) ? '/anime/:id' : url.pathname;
            if (config.matcher.includes(path) && rewrite(route(request(url.pathname+url.search)))===origin+shell)
              return handler.fulfill({path:'.'+shell});
          }
          if (['/catalog-reserve/app.js','/catalog-reserve/catalog-data.js','/komi-home-seed.js'].includes(url.pathname))
            return handler.fulfill({path:'.'+url.pathname});
        }
        bad.push(url.href);
        return handler.abort();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      page.on('pageerror',err=>errors.push(err.message));
      await page.addInitScript(()=>{
        if (location.origin==='https://komi.test' && !sessionStorage.getItem('sentinel')) {
          sessionStorage.setItem('sentinel','ok');
          localStorage.setItem('sb-fixture-auth-token','persist');
          localStorage.setItem('progress','17');
        }
      });
      async function open(path) {
        await page.goto(origin+path);
        await page.locator('.card').first().waitFor();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path);
      }
      await open('/');
      assert.match(await page.locator('h1').innerText(),/подборки/);
      await open('/catalog');
      await page.fill('#query','Нокотан');
      await page.locator('.card').first().click();
      await page.waitForURL('**/anime/58426');
      await page.locator('h1',{hasText:'Нокотан'}).waitFor();
      assert.deepEqual(players,[]);
      await page.getByText('Открыть плеер Kodik').click();
      await page.frameLocator('#player').getByText('Kodik fixture').waitFor();
      assert.deepEqual(players,['https://kodikdb.com/find-player?shikimoriID=58426']);
      await open('/anime/59978');
      assert.equal(await page.getByText('Открыть плеер Kodik').count(),1);
      for (const path of ['/anime/65209','/anime/99999999']) {
        await open(path);
        assert.equal(await page.getByText('Открыть плеер Kodik').count(),0);
      }
      await page.locator('.services a').first().click();
      await page.locator('.card').first().click();
      await page.locator('dialog[open]').waitFor();
      await open('/search?q=Нокотан');
      assert.match(await page.locator('#cards').innerText(),/Нокотан/);
      for (const path of ['/login','/watch-party','/?party=fixture','/shop','/#shop','/profile','/friends','/premium.html','/admin-security.html']) {
        await open(path);
        assert.match(await page.locator('h1').innerText(),/до 3 января/);
      }
      assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('sb-fixture-auth-token'),localStorage.getItem('progress')]),['persist','17']);
      assert.deepEqual(errors,[]);
      assert.deepEqual(bad,[]);
      console.log(width,'PASS. Supabase, sockets, unexpected network: 0. Kodik mocked:',players.length);
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
