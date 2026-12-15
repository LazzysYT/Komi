'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
let chromium;
try { ({ chromium } = require('playwright')); } catch {}

const root = path.resolve(__dirname, '..');
const origin = 'https://komi-recommendations.test';
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const actualPoster = id => 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx' + id + '-fixture.jpg';
const fallbackShiki = 'https://shikimori.io/uploads/poster/animes/90005/alternate.webp';
const fallbackKodik = 'https://images.example.net/posters/90005.webp';
const cardSelector = id => '#home-recommendations-rail [data-komi-anime-id="' + id + '"] img';

for (const width of [375, 390, 768, 1440]) {
  test('recommendation posters recover and stay lazy at ' + width + 'px', { skip: !chromium, timeout: 20000 }, async () => {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.KOMI_CHROME || undefined });
    try {
      const page = await browser.newPage({
        viewport: { width, height: 800 }, hasTouch: width < 768, isMobile: width < 768,
        reducedMotion: 'reduce'
      });
      const realApp = read('app-main.js');
      const testBridge = [
        'const escapeFriendHtml = value => String(value).replaceAll("&","&amp;").replaceAll(\'"\',"&quot;");',
        'const komiSafeUrl = value => value;',
        'const komiAnimeYear = anime => anime.year;',
        'const komiCatalogType = () => "Сериал";',
        realApp.slice(realApp.indexOf('function komiCardPosterSource('), realApp.indexOf('let komiRouletteRun'))
      ].join('\n');
      // Keep this isolated from the real API/auth and date-sensitive hero. The
      // rendered shelf, card markup, observer and error dispatch are production.
      const styles = [...read('index.html').matchAll(/<link rel="stylesheet" href="\/([^"?]+)\?[^"]+"(?! media="print")[^>]*>/g)]
        .map(([, name]) => '<link rel="stylesheet" href="/' + name + '">').join('');
      const body = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">' + styles +
        '<body class="komi-media-hub"><div style="height:1500px"></div><main id="mainContainer"></main>' +
        ['/player-core.js', '/poster-cache-client.js', '/home-discovery.js', '/dynamic-ui-events.js', '/fixture.js']
          .map(src => '<script defer src="' + src + '"></script>').join('');
      const requests = [];
      const hanging = [];
      // Keep this fixture on one shelf so scrolling tests the recommendation rail's lazy gate.
      const animeList = Array.from({ length: width < 768 ? 7 : 12 }, (_, i) => ({
        id: String(90001 + i), title: 'Тайтл ' + i, year: 2025, shikiRating: 9.9 - i / 10,
        poster: actualPoster(90001 + i), episodeCount: 0, type: 'tv'
      }));
      Object.assign(animeList[4],{poster_url:actualPoster(90005),poster:'',
        shikimori_poster:fallbackShiki.replace('https://shikimori.io',''),kodik_poster:fallbackKodik});
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin === origin) {
          if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body });
          if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'application/javascript', body: testBridge });
          const file = path.join(root, url.pathname);
          return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ path: file }) : route.abort();
        }
        const proxy = url.hostname === 'wsrv.nl';
        const source = proxy ? url.searchParams.get('url') : url.href;
        if (source === fallbackShiki || source === fallbackKodik) {
          requests.push({ id:90005, proxy, alternative:source });
          if (source === fallbackShiki) return route.fulfill({ status:404, body:'Not found' });
          return route.fulfill({ contentType:'image/gif', body:pixel });
        }
        const id = Number(source?.match(/\/bx(\d+)-fixture\.jpg$/)?.[1]);
        if (!id) return route.abort();
        requests.push({ id, proxy });
        if (id === 90002 && !proxy && source===actualPoster(90002)) {
          hanging.push(route);
          return;
        }
        if ((id === 90001 && !proxy && source===actualPoster(90001)) || id === 90003 || id === 90005) {
          return route.fulfill({ status: proxy ? 400 : 404, contentType: 'text/plain',
            headers: { 'X-Content-Type-Options': 'nosniff' }, body: proxy ? 'Domain or TLD blocked by policy' : 'Not found' });
        }
        return route.fulfill({ contentType: 'image/gif', headers: { 'Cache-Control': 'no-store' }, body: pixel });
      });
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      await page.evaluate(animeList => {
        const container = document.getElementById('mainContainer');
        container.innerHTML = window.KomiHomeDiscovery.render({
          animeList, now: Date.UTC(2026, 11, 6), year: anime => anime.year, renderCard
        });
        window.KomiHomeDiscovery.afterRender(container);
      }, animeList);
      const rail = page.locator('#home-recommendations-rail');
      assert.equal(await rail.getAttribute('aria-busy'), 'true');
      assert.deepEqual(requests, [], 'no recommendation requests before approaching the section');
      await rail.scrollIntoViewIfNeeded();
      const ready = (id, src) => page.waitForFunction(({ selector, src }) => {
        const image = document.querySelector(selector);
        return image?.dataset.komiPosterState === 'ready' && image.naturalWidth > 0 && image.getAttribute('src') === src;
      }, { selector: cardSelector(id), src }, { timeout: 5000 });
      await ready(90001, actualPoster(90001).replace("/large/","/medium/"));
      await ready(90002, actualPoster(90002).replace("/large/","/medium/"));
      assert.equal(hanging.length, 1);
      await hanging[0].fulfill({ contentType: 'image/gif', body: pixel }).catch(() => {});
      const img = page.locator(cardSelector(90002));
      assert.equal(await img.getAttribute('src'), actualPoster(90002).replace('/large/','/medium/'), 'late image cannot replace the winning direct cover');
      assert.equal(await img.getAttribute('data-komi-onerror'), null, 'legacy dispatcher must not compete with the loader');
      assert.equal(await img.getAttribute('loading'), 'eager', 'the shelf observer is the only lazy gate');
      for (const id of [90001, 90002]) {
        assert.deepEqual(requests.filter(hit => hit.id === id).map(hit => hit.proxy), [false, false], 'large then medium native cover');
      }
      const failed = page.locator(cardSelector(90003));
      await failed.scrollIntoViewIfNeeded();
      await page.waitForFunction(selector => {
        const image = document.querySelector(selector);
        return image?.dataset.komiPosterState === 'fallback' && image.naturalWidth > 0 && image.getAttribute('src') === '/anime-artwork.svg';
      }, cardSelector(90003), { timeout: 3000 });
      assert.equal(await failed.getAttribute('alt'), '');
      assert.equal(await failed.getAttribute('aria-label'), 'Постер недоступен');
      assert.equal(await page.locator('#home-recommendations-rail').getByText('Постер недоступен',{exact:true}).count(),0,
        'fallback label is accessible, not rendered copy');
      assert.deepEqual(requests.filter(hit => hit.id === 90003).map(hit => hit.proxy), [false,false,true]);
      const fast = page.locator(cardSelector(90004));
      await fast.scrollIntoViewIfNeeded();
      await fast.and(page.locator('img[data-komi-poster-state="ready"]')).waitFor();
      assert.deepEqual(requests.filter(hit => hit.id === 90004).map(hit => hit.proxy), [false], 'fast native cover avoids duplicate origin requests');
      const last = Number(animeList.at(-1).id);
      assert.equal(requests.some(hit => hit.id === last), false, 'offscreen card remains deferred horizontally');
      await page.locator(cardSelector(last)).scrollIntoViewIfNeeded();
      await page.locator(cardSelector(last)).and(page.locator('img[data-komi-poster-state="ready"]')).waitFor();
      assert.deepEqual(requests.filter(hit => hit.id === last).map(hit => hit.proxy), [false], 'scroll activates the deferred card');
      await page.locator(cardSelector(90005)).scrollIntoViewIfNeeded();
      await ready(90005,fallbackKodik);
      assert.deepEqual(requests.filter(hit => hit.id === 90005),[
        {id:90005,proxy:false},
        {id:90005,proxy:false,alternative:fallbackShiki},{id:90005,proxy:false,alternative:fallbackKodik}
      ],'same-title alternates are tried once and in order, without using a proxy');
    } finally {
      await browser.close();
    }
  });
}
