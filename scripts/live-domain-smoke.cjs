/* Read-only guest E2E against the actual production domain.
 * No sign-up, credentials, data modifications, room creation or RPC writes.
 * We check the DOM and navigation a real visitor can reach.
 */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const base='https://komianime.online/';
const output=path.join(__dirname,'../browser-test-results');
const checkedInHtml=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const expectedRevision=checkedInHtml.match(/<meta name="komi-ui-revision" content="([^"]+)"/)?.[1];
assert.match(expectedRevision,/^\d{8}-[\w-]+$/,'Checked-in release must declare its UI revision');
const mainPush=process.env.GITHUB_EVENT_NAME === 'push' && process.env.GITHUB_REF === 'refs/heads/main';
// Set KOMI_REQUIRE_LIVE_REVISION=1 for an explicit post-deployment check.
const exactRevision=mainPush||process.env.KOMI_REQUIRE_LIVE_REVISION==='1';
fs.mkdirSync(output,{recursive:true});

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
  const results=[];
  try {
    for(const width of [1440,390]){
      const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('dialog',dialog=>dialog.dismiss().catch(()=>{}));
      try {
        const response=await page.goto(base,{waitUntil:'domcontentloaded',timeout:60000});
        assert.ok(response?.ok(),'Production HTTPS returned '+response?.status());
        const deployedRevision=await page.locator('meta[name="komi-ui-revision"]').getAttribute('content');
        assert.match(deployedRevision,/^\d{8}-[\w-]+$/,'Production must declare its exact UI revision');
        const homepageHtml=await response.text();
        if(exactRevision) {
          assert.equal(deployedRevision,expectedRevision,
            'Main domain must serve the exact checked-in storefront revision');
          assert.equal(homepageHtml.match(/komi\.production\.css\?v=([^"]+)/)?.[1],expectedRevision,
            'The deployed HTML and stylesheet must belong to the same release');
        }
        // A newer production revision can ship while a PR is running. The
        // server-rendered storefront identifies its contract before hydration.
        const hasStaticStorefront=/<div\b[^>]*\bclass="[^"]*\bkomi-static-storefront\b[^"]*"/.test(homepageHtml);
        const knownStorefront=[expectedRevision,'20261204-obsidian-avatar','20261204-cinema-tooltips','20261204-cinema-large-icons','20261203-color-glass','20261203-viewing-path','20261203-palette'].includes(deployedRevision);
        const homeContract=knownStorefront||hasStaticStorefront?'storefront':
          deployedRevision==='20261125-v811-cinematic'?'legacy':'shared';
        console.log('Live production home contract',width,deployedRevision,homeContract);
        if(width===1440) {
          const enforced=(response.headers()['content-security-policy']||'');
          assert.ok(enforced.includes("script-src-elem 'self' https://cdn.jsdelivr.net"),
            'Production must enforce allowed script elements, not only Report-Only');
          assert.doesNotMatch(enforced,/script-src-elem[^;]*'unsafe-inline'/i,
            'Inline <script> must remain blocked on the real domain');
          const legacyAttrs=enforced.includes("script-src-attr 'unsafe-inline'");
          const strictAttrs=enforced.includes("script-src-attr 'none'");
          assert.ok(strictAttrs || legacyAttrs,
            'Production must explicitly declare the HTML event attribute restriction');
          if(process.env.KOMI_EXPECT_STRICT_CSP==='1') {
            assert.ok(strictAttrs,'The deployed release must reject all inline HTML event handlers');
          } else if(legacyAttrs) {
            console.warn('Production has previous CSP attr exception; strict deployment not live yet');
          }
          const appResponse=await page.request.get(base+'app-main.js',{timeout:20000});
          assert.equal(appResponse.status(),200,'Public app-main.js must load after inline script extraction');
          assert.match(appResponse.headers()['content-type']||'',/javascript/i);
          assert.ok((await appResponse.body()).length>100000,'Main app script appears truncated');
          if (mainPush) {
            const staticCards=[...homepageHtml.matchAll(/<a\b[^>]*class="komi-discovery-card komi-seo-card"[^>]*>/g)];
            assert.equal(staticCards.length,12,'First paint must expose twelve native recommendations');
            for(const [card]of staticCards)assert.match(card,/href="\/anime\/[1-9][0-9]{0,11}"/);
            const staticGenres=[...homepageHtml.matchAll(/<a\b[^>]*class="komi-home-filter-pill"[^>]*href="([^\"]+)"[^>]*data-komi-mood-genre="([^\"]+)"[^>]*>/g)];
            assert.equal(staticGenres.length,10,'First paint must expose all ten native genre links');
            for(const [,href,genre]of staticGenres){
              const destination=new URL(href.replace(/&amp;/g,'&'),base);
              assert.equal(destination.pathname,'/catalog');
              assert.equal(destination.searchParams.get('genre'),genre);
            }
            assert.doesNotMatch(homepageHtml,/id="komiHomeQuickFilters"|data-komi-more-filters="home"|data-komi-home-category=/,
              'Expanded filters and catalog categories belong in the catalog');
            console.log('PASS production first-paint recommendations, genre filters and catalog navigation');
            const cssHref=homepageHtml.match(/href="(\/komi\.production\.css\?v=[^"]+)"/)?.[1]
              || '/komi.production.css';
            const css=await page.request.get(new URL(cssHref,base).href,{timeout:20000});
            assert.equal(css.status(),200,'Current production CSS must be available');
            assert.match(css.headers()['content-type']||'',/text\/css/,'Stylesheet must be served as CSS');
            assert.ok((await css.body()).length>200000,'Production CSS is missing core styles');
            const denied=await page.request.get(
              base+'api/poster?src='+encodeURIComponent('https://127.0.0.1/private'),
              {timeout:20000});
            assert.equal(denied.status(),400,'Poster endpoint must reject arbitrary hosts before fetch');
            const poster=await page.request.get(
              base+'api/poster?src='+encodeURIComponent(
                'https://shikimori.io/uploads/poster/animes/52991/dc841cc9fce2aa1e9907a4b61c5d1d92.jpeg'),
              {timeout:30000});
            assert.ok([200,502].includes(poster.status()),'Poster cache route must exist and handle upstream outages');
            if (poster.status()===200) {
              assert.match(poster.headers()['content-type']||'',/^image\//);
              // Vercel strips s-maxage before forwarding the response to browsers.
              assert.match(poster.headers()['cache-control']||'',/max-age=60/);
              const cacheResult=poster.headers()['x-vercel-cache']||'unknown';
              console.log('Poster CDN cache result:',cacheResult);
            } else console.warn('Poster upstream unavailable; browser fallback to direct/local remains active');
            console.log('PASS production combined stylesheet and poster cache validation');
          }
          // This changes only the in-memory test page. No user account or
          // server data is touched.
          await page.evaluate(()=>{
            window.__liveCspInlineProbe=false;
            const inline=document.createElement('script');
            inline.textContent='window.__liveCspInlineProbe=true';
            document.body.appendChild(inline);
          });
          assert.equal(await page.evaluate(()=>window.__liveCspInlineProbe),false,
            'Live production CSP must block injected inline JavaScript');
          console.log('PASS production security headers, external main JS and enforced inline-script block');
        }
        // Signed-out home may intentionally not download the full catalog.
        // Wait for its real, validated compact feed or the existing full-load fallback.
        await page.waitForFunction(storefront=>(storefront &&
          document.documentElement.dataset.komiBoundedHome==='ready') ||
          (typeof catalogInitialLoadComplete!=='undefined' && catalogInitialLoadComplete),
        homeContract==='storefront',{timeout:75000});
        const homeSelector=homeContract==='storefront'?'#mainContainer .komi-home-popular .komi-discovery-card':
          homeContract==='legacy'?'#mainContainer .anime-card':'#mainContainer .hero-slide.active .komi-hub-title-text';
        if(homeContract==='storefront'){
          // The winter selection can push recommendations below the lazy rail's
          // observer margin. Bring the shell onscreen just like a visitor would.
          const recommendations=page.locator('#mainContainer .komi-home-popular .komi-home-rail');
          await recommendations.scrollIntoViewIfNeeded({timeout:30000});
        }
        await page.waitForSelector(homeSelector,{timeout:30000});
        const initial=await page.evaluate(({homeContract,deployedRevision})=>{
          const canonical=document.querySelector('link[rel=canonical]')?.href||'';
          const domain=location.hostname;
          const cardSelector=homeContract==='storefront'?'.komi-home-discovery .komi-home-popular .komi-discovery-card':
            '#mainContainer .anime-card';
          const cardCount=document.querySelectorAll(cardSelector).length;
          return {domain,canonical,cardCount,homeContract,deployedRevision,title:document.title,
             profileDrawer:!!document.getElementById('komiFriendsDrawer'),
             videoModal:!!document.getElementById('watchModal'),
             logo:!!document.querySelector('.komi-side-logo'),
             overflow:document.documentElement.scrollWidth>innerWidth+2,
             loading:!(homeContract==='storefront' && document.documentElement.dataset.komiBoundedHome==='ready') &&
               !(typeof catalogInitialLoadComplete!=='undefined' && catalogInitialLoadComplete)};
        },{homeContract,deployedRevision});
        assert.equal(initial.domain,'komianime.online');
        assert.ok(initial.canonical.startsWith(base),'Canonical URL should match the public domain');
        if(homeContract==='storefront'){
          assert.ok(initial.cardCount>0&&initial.cardCount<=12,'The recommendation rail must contain real bounded cards');
          const genres=page.locator('.komi-home-discovery .komi-home-genres-section a[data-komi-mood-genre]');
          assert.equal(await genres.count(),10,'Hydrated home must preserve the deployed native genre links');
          if(exactRevision){
            const tabs=page.locator('.komi-home-genres-section [aria-label="Подборки каталога"] .komi-home-filter-pill');
            assert.equal(await tabs.count(),5,'Home category tabs must not duplicate the evening preset');
            assert.equal(await tabs.first().evaluate(el=>getComputedStyle(el).borderBottomWidth),'2px');
            assert.equal(await genres.first().evaluate(el=>getComputedStyle(el).fontSize),'13px');
            for(const selector of ['.komi-home-updated','.komi-home-current-year']){
              const shelf=page.locator('#mainContainer '+selector);
              if(await shelf.count())await shelf.first().scrollIntoViewIfNeeded();
            }
            const shelfIds=await page.evaluate(()=>['.komi-home-updated','.komi-home-popular','.komi-home-current-year'].map(selector=>{
              const section=document.querySelector('#mainContainer '+selector);
              if(!section)return [];
              const cards=[...section.querySelectorAll('[data-komi-anime-id]')];
              for(const template of section.querySelectorAll('template[data-komi-lazy-shelf]'))cards.push(...template.content.querySelectorAll('[data-komi-anime-id]'));
              return [...new Set(cards.map(el=>el.dataset.komiAnimeId).filter(Boolean))];
            }));
            assert.ok(shelfIds[1].length>0,'Recommendations must contain titles');
            assert.equal(shelfIds.flat().length,new Set(shelfIds.flat()).size,'Home shelves must not duplicate title IDs');
            const notice=page.locator('#komiHomeUpcoming.komi-home-calendar-notice');
            if(await notice.count()){
              assert.match(await notice.getByRole('status').textContent(),/Расписание ближайших серий обновляется автоматически/);
              assert.ok((await notice.boundingBox()).height<=48.5,'Empty calendar should be compact');
            }
            console.log('PASS production distinct shelves, category tabs, genre chips and compact calendar');
          }
        }else if(homeContract==='legacy'){
          assert.ok(initial.cardCount>0,'The deployed V8.11 home must contain real anime cards');
        }else{
          // A different deployed revision must still expose a real hero and
          // usable catalog; an empty page never counts as a passing fallback.
          assert.ok((await page.locator('#mainContainer .hero-slide.active .komi-hub-title-text').innerText()).trim().length>0,
            'The deployed home hero must name a real title');
          assert.equal(await page.locator('#mainContainer .hero-slide.active .komi-hub-play').isVisible(),true,
            'The deployed hero must expose its watch action');
          await page.evaluate(()=>navigate('catalog'));
          await page.waitForSelector('#komiCatalogGrid :is(.anime-card,.komi-catalog-card)',{timeout:30000});
          initial.cardCount=await page.locator('#komiCatalogGrid :is(.anime-card,.komi-catalog-card)').count();
          initial.cardScope='catalog';
          assert.ok(initial.cardCount>0,'The deployed catalog must contain real anime cards');
          assert.ok((await page.locator('#komiCatalogGrid :is(.anime-card,.komi-catalog-card)').first().innerText()).trim().length>0);
          await page.evaluate(()=>navigate('home'));
          await page.waitForSelector('#mainContainer .hero-slide.active .komi-hub-title-text');
        }
        assert.equal(initial.overflow,false,'Page should not overflow horizontally');
        // Verify the actual production asset response, not an assumed Vite/public path.
        const posterResponse=await page.request.get(new URL('anime-artwork.svg',base).href,{timeout:15000});
        assert.equal(posterResponse.status(),200,'Random anime fallback must be publicly served');
        assert.ok((posterResponse.headers()['content-type']||'').includes('image/svg+xml'),
          'Random anime artwork must be served as SVG, not an HTML fallback');
        if(width===1440){
          // These must be served as HTML/XML by Vercel, not just appear in GitHub.
          const detail=await page.request.get(base+'anime/52991',{timeout:30000});
          assert.equal(detail.status(),200,'SEO anime detail URL must return HTTP 200');
          assert.match(detail.headers()['content-type']||'',/text\/html/,
            'Anime detail must be real HTML');
          const seoHtml=await detail.text();
          assert.match(seoHtml,/<title>[^<]+(?:KomiAnime|Komi Anime)<\/title>/);
          assert.match(seoHtml,/href="https:\/\/komianime\.online\/anime\/52991"/);
          assert.match(seoHtml,/application\/ld\+json/);
          const sitemap=await page.request.get(base+'sitemap.xml',{timeout:60000});
          assert.equal(sitemap.status(),200,'Live XML sitemap must be available');
          assert.match(sitemap.headers()['content-type']||'',/xml/);
          const sitemapXml=await sitemap.text();
          assert.match(sitemapXml,/<urlset/);
          const indexed=(sitemapXml.match(/<url>/g)||[]).length;
          assert.ok(indexed>=7000,'Expected 7000+ URLs, got '+indexed);
          assert.match(sitemapXml,/https:\/\/komianime\.online\/anime\/52991/);
          const robots=await page.request.get(base+'robots.txt',{timeout:12000});
          assert.equal(robots.status(),200,'robots.txt must be available');
          const robotsText=await robots.text();
          assert.match(robotsText,/Sitemap: https:\/\/komianime\.online\/sitemap\.xml/);
          assert.match(robotsText,/Allow:\s*\//);
          assert.doesNotMatch(robotsText,/Disallow:\s*\/anime\//,'Anime pages must be crawlable');
          // This is a production domain, not a preview deployment: it must be
          // public even when Vercel Authentication protects preview branches.
          // Run on PRs too, so changing Vercel's project-level SSO settings
          // cannot silently break shared anime links.
          const mirror=await page.request.get('https://komi-six.vercel.app/anime/52991',{timeout:30000});
          assert.equal(mirror.status(),200,'Public production mirror must not require Vercel sign-in');
          assert.match(mirror.headers()['content-type']||'',/text\/html/i,'Mirror route must serve SSR HTML');
          const mirrorHtml=await mirror.text();
          assert.match(mirrorHtml,/rel="canonical" href="https:\/\/komianime\.online\/anime\/52991"/,
            'Mirror SSR title must point to canonical primary-domain URL');
          assert.match(mirrorHtml,/Фрирен/,'Mirror SSR route must render the real anime title');
          assert.doesNotMatch(mirrorHtml,/Vercel Authentication|PERMISSION_DENIED/i);
          assert.match(mirror.headers()['x-robots-tag']||'',/noindex/i,'Mirror title must not be indexed');
          assert.doesNotMatch(detail.headers()['x-robots-tag']||'',/noindex/i,'Primary canonical title must be indexable');
          // Unlike a raw HTTP GET, these checks exercise an actual fresh browser
          // context (incognito-equivalent), direct address-bar navigation and F5.
          // Never use the SPA home page as a fallback for title detail SSR.
          for(const host of ['komianime.online','komi-six.vercel.app']){
            const isolated=await browser.newContext({viewport:{width:1280,height:800}});
            try{
              const titleTab=await isolated.newPage();
              const directUrl='https://'+host+'/anime/52991';
              const direct=await titleTab.goto(directUrl,{waitUntil:'domcontentloaded',timeout:45000});
              assert.equal(direct?.status(),200,'Fresh direct title route failed on '+host);
              assert.equal(new URL(titleTab.url()).pathname,'/anime/52991');
              assert.match(await titleTab.locator('h1').innerText(),/Фрирен/);
              if(exactRevision&&host==='komianime.online'){
                await titleTab.waitForFunction(()=>{const img=document.querySelector('.komi-title-backdrop img');return img&&getComputedStyle(img).filter==='blur(12px)'&&getComputedStyle(img).opacity==='0.32';},null,{timeout:12000});
                console.log('PASS production title backdrop');
              }
              assert.equal(await titleTab.locator('link[rel="canonical"]').getAttribute('href'),
                'https://komianime.online/anime/52991');
              assert.match(await titleTab.locator('meta[property="og:image"]').getAttribute('content'),
                /^https:\/\/komianime\.online\/api\/poster\?src=/);
              const refreshed=await titleTab.reload({waitUntil:'domcontentloaded',timeout:45000});
              assert.equal(refreshed?.status(),200,'F5 direct title reload failed on '+host);
              assert.equal(new URL(titleTab.url()).pathname,'/anime/52991');
              assert.match(await titleTab.locator('h1').innerText(),/Фрирен/);
              console.log('PASS isolated browser direct URL + F5 on',host);
            }finally{await isolated.close()}
          }
          if(process.env.GITHUB_EVENT_NAME === 'push' && process.env.GITHUB_REF === 'refs/heads/main'){
            assert.match(seoHtml,/<meta name="twitter:image" content="https:\/\/komianime\.online\/api\/poster\?src=/);
            assert.match(seoHtml,/<meta property="og:image:alt" content="Постер аниме/);
            assert.match(seoHtml,/<meta property="og:site_name" content="(?:KomiAnime|Komi Anime)">/);
            console.log('PASS production per-anime OpenGraph and Twitter metadata');
          }
          console.log('PASS public mirror /anime/52991, canonical SEO, noindex and production routing');
          console.log('PASS SEO production: anime detail, JSON-LD, sitemap',indexed,'URLs, robots');
        }
        const posterText=await posterResponse.text();
        assert.ok(posterText.includes('<svg')&&posterText.includes('</svg>'),'Poster fallback must be valid SVG markup');
        if(exactRevision){
          const fallback=fs.readFileSync(path.join(__dirname,'../anime-artwork.svg'),'utf8');
          const normalize=svg=>svg.replaceAll('\r\n','\n').trim();
          assert.equal(normalize(posterText),normalize(fallback),'Published fallback must match the release artwork');
          assert.doesNotMatch(posterText,/Нет обложки|Постер недоступен/);
        }
        await page.waitForFunction(()=>{
          const image=document.getElementById('rouletteImage');
          return image?.complete && image.naturalWidth>0;
        },null,{timeout:12000});
        assert.ok((await page.locator('#rouletteImage').getAttribute('src')).endsWith('anime-artwork.svg'));
        const quickDialog=page.locator('dialog#komiQuickAccess');
        const modern=await quickDialog.count()>0;
        const toolsMenu=modern?quickDialog:page.locator('details.komi-hub-tools-menu');
        const dockMenu=page.locator('#sideMenuBtn');
        const toolsTrigger=modern?page.locator('#komiJourneyAccount'):
          await dockMenu.isVisible()?dockMenu:toolsMenu.locator('summary');
        const toolsPanel=toolsMenu.locator('.komi-hub-tools-panel');
        assert.equal(await toolsMenu.evaluate(menu=>menu.open),false,
          'Account or supplementary navigation must start collapsed');
        assert.equal(await toolsPanel.isVisible(),false);
        await toolsTrigger.click();
        assert.equal(await toolsMenu.evaluate(menu=>menu.open),true);
        await toolsPanel.waitFor({state:'visible',timeout:5000});
        if(modern) assert.equal(await quickDialog.evaluate(dialog=>dialog.matches(':modal')),true);
        // Socials may live in the profile disclosure (old masthead) or the
        // public footer (Obsidian); both must remain discoverable without login.
        const footerSocials=page.locator('footer nav[aria-label="Социальные сети Komi Anime"]');
        const textFooter=!exactRevision && deployedRevision==='20261214-mono' && !await footerSocials.count();
        if(textFooter || await footerSocials.count()){
          await page.keyboard.press('Escape');
          await toolsPanel.waitFor({state:'hidden'});
          assert.equal(await toolsTrigger.evaluate(trigger=>trigger===document.activeElement),true);
          await page.locator('footer.komi-public-footer').scrollIntoViewIfNeeded();
        }
        if(textFooter){
          for(const [name,href] of [['Telegram','https://t.me/+X9yUQPEBldo2MzNi'],['TikTok','https://www.tiktok.com/@komi_animeofficial']]){
            const link=page.locator('footer.komi-public-footer').getByRole('link',{name});
            assert.equal(await link.isVisible(),true);
            assert.equal(await link.getAttribute('href'),href);
          }
        } else {
        const socials=await page.evaluate(()=>Array.from(document.querySelectorAll('nav[aria-label="Социальные сети Komi Anime"] a')).map(link=>{
          const svg=link.querySelector('svg');
          const icon=svg?.querySelector('path');
          const box=link.getBoundingClientRect();
          const svgBox=svg?.getBoundingClientRect();
          const style=getComputedStyle(link);
          const svgStyle=svg?getComputedStyle(svg):null;
          return {href:link.href,ariaLabel:link.getAttribute('aria-label'),hasSvg:Boolean(icon),
            width:box.width,height:box.height,visibility:style.visibility,display:style.display,
            svgWidth:svgBox?.width||0,svgHeight:svgBox?.height||0,svgVisibility:svgStyle?.visibility||'hidden',
            pathArea:icon?Math.abs(icon.getBBox().width*icon.getBBox().height):0};
        }));
        assert.equal(socials.length,2,'TikTok and Telegram links must exist');
        for (const link of socials) {
          assert.ok(link.hasSvg,'Social link must have a rendered SVG icon');
          assert.ok(link.width>=30&&link.height>=30,'Social links must have a usable click target');
          assert.ok(link.visibility!=='hidden'&&link.display!=='none','Social icons must be visible');
          assert.ok(link.svgWidth>=16&&link.svgHeight>=16,'Social SVG must have visible rendered size');
          assert.equal(link.svgVisibility,'visible','Social SVG itself must not be CSS-hidden');
          assert.ok(link.pathArea>10,'Social SVG should contain drawable path geometry');
        }
        }
        if (!textFooter && !await footerSocials.count()) {
          if (modern) {
            assert.equal(await quickDialog.evaluate(dialog=>dialog.matches(':modal')),true);
            await page.keyboard.press('Escape');
            assert.equal(await toolsTrigger.evaluate(trigger=>trigger===document.activeElement),true);
          } else await toolsTrigger.click();
        }
        assert.equal(await toolsMenu.evaluate(menu=>menu.open),false);
        await toolsPanel.waitFor({state:'hidden'});
        const adminDisabled=await page.evaluate(async()=>{
          const originalAlert=window.alert;
          window.alert=()=>{};
          try {return (await requireServerAdmin(true))===false
            && !document.getElementById('adminModal')
            && !document.getElementById('addModal')
            && !document.getElementById('adminPanelBtn')
            && !document.getElementById('addAnimeBtn');}
          finally {window.alert=originalAlert;}
        });
        assert.equal(adminDisabled,true,'Client admin actions must remain disabled for guests');
        const menuCommunity = toolsMenu.locator('[data-komi-click="friends-all-open"]');
        const headerCommunity = page.locator('#komiTopFriends,#sideFriendsBtn').filter({visible:true}).first();
        if (await menuCommunity.count()) {
          await toolsTrigger.click();
          await menuCommunity.click({timeout:10000});
        } else if (await headerCommunity.isVisible()) {
          await headerCommunity.click({timeout:10000});
        } else {
          assert.ok(['20261203-palette','20261125-v811-cinematic'].includes(deployedRevision),
            'The deployed release must expose a reachable community control');
          console.warn('Checking the drawer directly on older revision',deployedRevision);
          await page.evaluate(()=>openFriendsDrawer());
        }
        await page.waitForFunction(()=>document.getElementById('komiFriendsDrawer').classList.contains('open'));
        await page.waitForFunction(()=>!document.getElementById('komiFriendsDrawer').hasAttribute('inert'));
        // The drawer transitions visibility over ~280ms; wait for the actual visible frame.
        await page.waitForFunction(()=>getComputedStyle(document.getElementById('komiFriendsDrawer')).visibility==='visible',null,{timeout:8000});
        const drawer=await page.evaluate(()=>({
          visible:getComputedStyle(document.getElementById('komiFriendsDrawer')).visibility,
          hasSearch:!!document.getElementById('komiFriendsSearch'),
          readable:document.getElementById('komiFriendsDrawerList').textContent.trim().length>0
        }));
        assert.equal(drawer.visible,'visible');
        assert.equal(drawer.hasSearch,true);
        assert.equal(drawer.readable,true,'An opened community drawer must contain readable content');
        assert.notEqual(await page.locator('#komiFriendsDrawer').getAttribute('aria-hidden'),'true',
          'Visible friends drawer must not be hidden from assistive technologies');
        const publicRanking=page.locator('#komiFriendsDrawer .stream-ranking');
        if(await publicRanking.count()){
          assert.equal(await page.locator('#komiFriendsSearch').isVisible(),false);
          assert.equal(await publicRanking.getByRole('button',{name:'Войти для участия'}).isVisible(),true);
          assert.equal(await publicRanking.getByText('Топ пользователей',{exact:true}).isVisible(),true);
          await publicRanking.locator('[data-komi-rank="episodes"]').click();
          assert.equal(await publicRanking.locator('[data-komi-rank="episodes"]').getAttribute('aria-pressed'),'true');
          assert.equal(await page.locator('#komiFriendsMyTab').isVisible(),false);
          assert.equal(await page.locator('#komiFriendsDrawerList .komi-friends-add').count(),0);
        }else{
        await page.locator('#komiFriendsSearch').fill('CI-AUTOTEST');
        if(homeContract!=='legacy'){
          const guestList=page.locator('#komiFriendsDrawerList');
          assert.equal(await guestList.getByRole('button',{name:'Войти',exact:true}).isVisible(),true,
            'Guests must receive an immediate visible sign-in action');
          assert.equal(await guestList.getByText('Войдите, чтобы видеть друзей и участников сообщества.',{exact:true}).isVisible(),true);
          assert.equal(await guestList.getAttribute('aria-busy'),'false',
            'Typing in the guest search must not start an endless directory loader');
          assert.equal(await guestList.locator('.komi-friends-person, .komi-friends-add').count(),0,
            'An unverified guest must not see cached profiles or friend-request actions');
          assert.equal(await page.locator('#komiFriendsMyTab').isVisible(),false,
            'Private friends navigation must stay unavailable to guests');
        }
        }
        if(exactRevision&&width===1440&&homeContract==='storefront'){
          const dock=page.locator('#komiFriendsDrawer .komi-friends-dock-toggle');
          await dock.click();
          await page.waitForFunction(()=>document.getElementById('komiFriendsDrawer').classList.contains('komi-friends-docked')&&localStorage.getItem('komi_friends_dock_v1')==='open');
          assert.equal(await page.locator('#mainAppLayoutContainer').evaluate(el=>getComputedStyle(el).marginRight),'320px');
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
        }
        await page.locator('#komiFriendsDrawer .komi-friends-close').count().then(async count=>{
          if(count)await page.locator('#komiFriendsDrawer .komi-friends-close').click();
          else await page.evaluate(()=>closeFriendsDrawer());
        });
        await page.waitForFunction(()=>document.getElementById('komiFriendsDrawer').hasAttribute('inert'));
        if(exactRevision&&width===1440&&homeContract==='storefront'){
          await page.waitForFunction(()=>localStorage.getItem('komi_friends_dock_v1')==='closed');
          assert.notEqual(await page.locator('#mainAppLayoutContainer').evaluate(el=>getComputedStyle(el).marginRight),'320px');
          console.log('PASS production desktop friends dock and collapse preference');
        }
        assert.equal(await page.locator('#komiFriendsDrawer').getAttribute('aria-hidden'),'true',
          'Closed friends drawer must be hidden from assistive technologies');
        await page.evaluate(()=>openWatchPartyHub());
        await page.waitForFunction(()=>document.getElementById('authModal').classList.contains('active'));
        const google=page.locator('#authModal .komi-google-btn');
        assert.equal(await google.isVisible(),true,'Google sign-in must have a visible button');
        assert.ok((await google.innerText()).includes('Google'),'Google sign-in must have readable text');
        assert.equal(await page.locator('#tabLoginBtn').isVisible(),false,
          'Login footer link stays hidden while the login form itself is active');
        assert.equal(await page.locator('#tabRegisterBtn').isVisible(),true,
          'Login view must offer the register link');
        assert.equal(await page.locator('#loginFormContainer button[type="submit"]').isVisible(),true,
          'Komi sign-in submit button must be visible');
        await page.locator('#tabRegisterBtn').click();
        assert.equal(await page.locator('#registerFormContainer button[type="submit"]').isVisible(),true,
          'Registration submit button must appear when switching tabs');
        assert.equal(await page.locator('#tabLoginBtn').isVisible(),true,
          'Registration view must offer a visible return-to-login link');
        assert.equal(await page.locator('#tabRegisterBtn').isVisible(),false);
        await page.locator('#tabLoginBtn').click();
        assert.equal(await page.locator('#loginFormContainer button[type="submit"]').isVisible(),true);
        assert.equal(await page.locator('#tabRegisterBtn').isVisible(),true,
          'Switching back must restore the registration link');
        assert.equal(await page.locator('#tabLoginBtn').isVisible(),false);
        await page.evaluate(()=>closeAuthModal());
        await page.evaluate(()=>{location.hash='#shop'});
        await page.waitForSelector('#anicoin-title',{timeout:15000});
        await page.evaluate(()=>{location.hash='#catalog'});
        await page.waitForFunction(()=>currentView==='catalog');
        await page.waitForSelector('#komiCatalogGrid :is(.anime-card,.komi-catalog-card)',{timeout:30000});
        const finish=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth+2,route:location.hash}));
        assert.equal(finish.overflow,false,'Catalog must not overflow horizontally');
        assert.equal(finish.route,'#catalog');
        assert.deepEqual(errors,[],'Page threw JavaScript exceptions');
        const result={width,initial,drawer,finish,errors};
        results.push(result);
        await page.screenshot({path:path.join(output,'live-komianime-'+width+'.png'),fullPage:true});
        console.log('PASS live production visitor',JSON.stringify(result));
      }catch(e){
        results.push({width,failed:e.message,errors});
        console.error('FAIL live production visitor',width,e.stack||e.message,'pageerrors',errors);
        process.exitCode=1;
      }finally{await page.close()}
    }
  }finally{
    fs.writeFileSync(path.join(output,'live-domain-results.json'),JSON.stringify(results,null,2));
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
