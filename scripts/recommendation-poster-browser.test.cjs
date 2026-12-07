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
const actualPoster = (id, size = 'large') => 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/' + size + '/bx' + id + '-fixture.jpg';
const cardSelector = id => (id < 90100 ? '#home-recommendations-rail' : '#home-recent-rail') + ' [data-komi-anime-id="' + id + '"] img';

for (const width of [390, 1440]) {
  test('home release and recommendation posters recover and stay lazy at ' + width + 'px', { skip: !chromium, timeout: 20000 }, async () => {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.KOMI_CHROME || undefined });
    try {
      const page = await browser.newPage({
        viewport: { width, height: 800 }, hasTouch: width < 768, isMobile: width < 768,
        reducedMotion: 'reduce'
      });
      const realApp = read('app-main.js');
      const testBridge = [
        'const escapeFriendHtml = String;',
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
        ['/player-core.js', '/poster-cache-client.js', '/home-release-shelves.js', '/home-discovery.js', '/dynamic-ui-events.js', '/fixture.js']
          .map(src => '<script defer src="' + src + '"></script>').join('');
      const requests = [];
      const hanging = [];
      const recentPending = new Map();
      const simulateSlowRecent = width === 390;
      if (simulateSlowRecent) await page.clock.install({ time: Date.UTC(2026, 11, 6, 12) });
      const animeList = Array.from({ length: width < 768 ? 7 : 12 }, (_, i) => ({
        id: String(90001 + i), title: 'Тайтл ' + i, year: 2026, shikiRating: 9.9 - i / 10,
        poster: actualPoster(90001 + i), episodeCount: 0, type: 'tv'
      }));
      const recent = Array.from({ length: 7 }, (_, i) => ({
        id: String(90101 + i), title: 'Новая серия ' + i, year: 2026, shikiRating: 8,
        poster: actualPoster(90101 + i), episodeCount: 3, type: 'tv', syncStatus: 'synced',
        lastEpisodeNumber: 3, lastEpisodeAddedAt: new Date(Date.UTC(2026, 11, 6, 11, 59 - i)).toISOString()
      }));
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
        const id = Number(source?.match(/\/bx(\d+)-fixture\.jpg$/)?.[1]);
        if (!id) return route.abort();
        const size = proxy ? 'proxy' : url.pathname.includes('/medium/') ? 'medium' : 'large';
        requests.push({ id, size });
        if (simulateSlowRecent && (id === 90101 || id === 90102)) {
          recentPending.set(id + ':' + size, route);
          return;
        }
        if (id === 90002 && size === 'medium' && !simulateSlowRecent) {
          hanging.push(route);
          return;
        }
        if (proxy || ([90001, 90002].includes(id) && size === 'medium') || id === 90003 || id === 90102) {
          return route.fulfill({ status: proxy ? 400 : 404, contentType: 'text/plain',
            headers: { 'X-Content-Type-Options': 'nosniff' }, body: proxy ? 'Domain or TLD blocked by policy' : 'Not found' });
        }
        return route.fulfill({ contentType: 'image/gif', headers: { 'Cache-Control': 'no-store' }, body: pixel });
      });
      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      await page.evaluate(animeList => {
        const container = document.getElementById('mainContainer');
        container.innerHTML = window.KomiHomeDiscovery.render({
          animeList, now: Date.UTC(2026, 11, 6, 12), year: anime => anime.year, renderCard,
          artwork: () => "/anime-artwork.svg",
          posterSource: (anime, native) => komiCardPosterSource(anime.poster || anime.banner, native)
        });
        window.KomiHomeDiscovery.afterRender(container);
      }, [...animeList, ...recent]);
      const rail = page.locator('#home-recommendations-rail');
      assert.equal(await rail.getAttribute('aria-busy'), 'true');
      assert.deepEqual(requests, [], 'no recommendation requests before approaching the section');
      const freshRail = page.locator('#home-recent-rail');
      await freshRail.scrollIntoViewIfNeeded();
      const ready = (id, src) => page.waitForFunction(({ selector, src }) => {
        const image = document.querySelector(selector);
        return image?.dataset.komiPosterState === 'ready' && image.naturalWidth > 0 && image.getAttribute('src') === src;
      }, { selector: cardSelector(id), src }, { timeout: 5000 });
      const exhausted = async id => {
        const broken = page.locator(cardSelector(id));
        await broken.scrollIntoViewIfNeeded();
        await page.waitForFunction(selector => {
          const image = document.querySelector(selector);
          return image?.dataset.komiPosterState === 'fallback' && image.naturalWidth > 0 &&
            image.getAttribute('src') === '/anime-artwork.svg' && getComputedStyle(image).visibility === 'visible';
        }, cardSelector(id), { timeout: 4000 });
      };
      if (simulateSlowRecent) {
        await page.waitForFunction(selectors => selectors.every(selector => {
          const img = document.querySelector(selector);
          const railRect = img?.closest('#home-recent-rail').getBoundingClientRect();
          const rect = img?.getBoundingClientRect();
          return img?.src.includes('/medium/') && rect.right > Math.max(0, railRect.left) &&
            rect.left < Math.min(innerWidth, railRect.right) && rect.bottom > 0 && rect.top < innerHeight;
        }), [cardSelector(90101), cardSelector(90102)]);
        await page.clock.runFor(8750);
        for (const id of [90101, 90102]) {
          assert.equal(await page.locator(cardSelector(id)).getAttribute('src'), actualPoster(id, 'medium'),
            'Visible recent native poster is still attempting its real source after 8.5 seconds');
        }
        const delayed = recentPending.get('90101:medium');
        assert.ok(delayed, 'The real primary was requested through the browser');
        await delayed.fulfill({ contentType: 'image/gif', body: pixel });
        await ready(90101, actualPoster(90101, 'medium'));
        await page.clock.runFor(6000);
      }
      await ready(90101, actualPoster(90101, 'medium'));
      assert.equal(await page.locator(cardSelector(90101)).getAttribute('loading'), 'eager');
      assert.equal(await page.locator(cardSelector(90101)).getAttribute('fetchpriority'), 'auto');
      await exhausted(90102);
      assert.deepEqual(requests.filter(hit => hit.id === 90101).map(hit => hit.size),
        simulateSlowRecent ? ['medium', 'large'] : ['medium']);
      assert.deepEqual(requests.filter(hit => hit.id === 90102).map(hit => hit.size), ['medium', 'large']);
      assert.equal(requests.some(hit => hit.size === 'proxy'), false, 'neither rail uses wsrv for valid AniList covers');

      await rail.scrollIntoViewIfNeeded();
      await ready(90001, actualPoster(90001));
      await ready(90002, actualPoster(90002));
      if (!simulateSlowRecent) {
        assert.equal(hanging.length, 1);
        await hanging[0].fulfill({ contentType: 'image/gif', body: pixel }).catch(() => {});
      }
      const img = page.locator(cardSelector(90002));
      assert.equal(await img.getAttribute('src'), actualPoster(90002), 'late medium cannot replace the winning original cover');
      assert.equal(await img.getAttribute('data-komi-onerror'), null, 'legacy dispatcher must not compete with the loader');
      assert.equal(await img.getAttribute('loading'), 'eager', 'the shelf observer is the only lazy gate');
      for (const id of [90001, 90002]) {
        assert.deepEqual(requests.filter(hit => hit.id === id).map(hit => hit.size), ['medium', 'large'], 'one medium and one original request');
      }
      await exhausted(90003);
      // Chromium may cancel the losing original before request interception
      // sees it on a failing card. The visible K and at-most-once order matter.
      const brokenRequests = requests.filter(hit => hit.id === 90003).map(hit => hit.size);
      assert.ok(brokenRequests.join(',') === 'medium' || brokenRequests.join(',') === 'medium,large');
      const fast = page.locator(cardSelector(90004));
      await fast.scrollIntoViewIfNeeded();
      await fast.and(page.locator('img[data-komi-poster-state="ready"]')).waitFor();
      assert.deepEqual(requests.filter(hit => hit.id === 90004).map(hit => hit.size), ['medium'], 'fast medium avoids duplicate requests');
      const last = Number(animeList.at(-1).id);
      assert.equal(requests.some(hit => hit.id === last), false, 'offscreen card remains deferred horizontally');
      await page.locator(cardSelector(last)).scrollIntoViewIfNeeded();
      await page.locator(cardSelector(last)).and(page.locator('img[data-komi-poster-state="ready"]')).waitFor();
      assert.deepEqual(requests.filter(hit => hit.id === last).map(hit => hit.size), ['medium'], 'scroll activates the deferred card');
      assert.equal(requests.some(hit => hit.size === 'proxy'), false);
    } finally {
      await browser.close();
    }
  });
}
