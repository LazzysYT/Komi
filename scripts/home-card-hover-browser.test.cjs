'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
let chromium;
try { ({ chromium } = require('playwright')); } catch {}

const root = path.resolve(__dirname, '..');
const origin = 'https://komi-card-hover.test';
const decoration = node => getComputedStyle(node).textDecorationLine;

test('home cards omit blank metadata and pass poster alternates only to the home loader', () => {
  const app = fs.readFileSync(path.join(root, 'app-main.js'), 'utf8');
  const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const scope = {
    KomiPlayerCore: require('../player-core'), escapeFriendHtml: escapeHtml,
    komiAnimeYear: card => card.year, komiCatalogType: card => card.type,
    komiCardPosterSource: raw => ({ preferred: raw || '/anime-artwork.svg' }),
    window: { komiHomePosterSource: () => ({ preferred: 'https://image.example/p.jpg',
      alternates: ['https://image.example/alt.jpg?a=1&b=2'] }) }
  };
  vm.runInNewContext(app.slice(app.indexOf('function renderCard('), app.indexOf('let komiRouletteRun')), scope);
  const anime = { id: '45211', title: 'Неполное описание', year: '  ', type: '',
    episodeCount: 9, syncStatus: 'synced', poster: 'https://image.example/legacy.jpg' };
  const home = scope.renderCard(anime, { variant: 'discovery' });
  assert.match(home, /<small>9 сер\.<\/small>/);
  assert.match(home, /data-komi-home-poster/);
  assert.match(home, /data-poster-alternates="\[&quot;https:\/\/image\.example\/alt\.jpg\?a=1&amp;b=2&quot;\]"/);
  assert.doesNotMatch(home, /data-komi-onerror/);
  anime.year = 2026;
  assert.match(scope.renderCard(anime, { variant: 'discovery' }), /<small>2026 · 9 сер\.<\/small>/);
  const eager = scope.renderCard(anime, { variant: 'discovery', deferArtwork: false });
  assert.doesNotMatch(eager, /data-komi-home-(?:card|poster)|data-poster-alternates/);
  const catalog = scope.renderCard(anime, { variant: 'catalog' });
  assert.match(catalog, /<small>2026 · 9 сер\.<\/small>/);
  assert.doesNotMatch(catalog, /data-komi-home-(?:card|poster)|data-poster-alternates/);
});

test('home title and episode cards do not underline their names, retaining click targets and keyboard focus',
  { skip: !chromium, timeout: 20000 }, async () => {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.KOMI_CHROME || undefined });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(5000);
      const read = name => fs.readFileSync(path.join(root, name), 'utf8');
      const app = read('app-main.js');
      const now = Date.now();
      const anime = {
        id: '45211', title: 'Монолог фармацевта 3', shikiRating: 8.6,
        year: 2026, type: 'tv', poster: '/anime-artwork.svg', episodeCount: 9,
        syncStatus: 'synced', lastEpisodeNumber: 9,
        lastEpisodeAddedAt: new Date(now - 3600000).toISOString()
      };
      const currentPlayer = require('../player-core');
      const scope = {
        KomiPlayerCore: currentPlayer, escapeFriendHtml: String,
        komiAnimeYear: card => card.year, komiCatalogType: () => 'Сериал',
        komiCardPosterSource: card => ({ preferred: card })
      };
      vm.runInNewContext(app.slice(app.indexOf('function renderCard('), app.indexOf('let komiRouletteRun')), scope);
      const titleCard = scope.renderCard(anime, { variant: 'discovery' });
      const recent = require('../home-release-shelves').renderRecent({ animeList: [anime], now });
      const styles = [...read('index.html').matchAll(/<link rel="stylesheet" href="\/([^"?]+)\?[^"]+"(?! media="print")[^>]*>/g)]
        .map(([, name]) => '<link rel="stylesheet" href="/' + name + '">').join('');
      const body = '<!doctype html><meta charset="utf-8">' + styles + '<body class="komi-media-hub"><main id="mainContainer">' +
        '<div class="komi-home-storefront"><section class="komi-home-popular">' + titleCard +
        '</section>' + recent + '</div></main>' +
        '<script>let currentUser = null; window.openAuthModal = (...args) => { window.authPrompt = args; };' +
        ' window.openWatchModal = id => { window.watchRequest = id; };</script>' +
        '<script src="/catalog-quick-actions.js"></script></body>';
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body });
        if (url.pathname === '/anime/45211') return route.fulfill({ body: 'Title opened' });
        const file = path.join(root, url.pathname);
        return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ path: file }) : route.abort();
      });
      await page.goto(origin, { waitUntil: 'load' });
      const title = page.locator('.komi-home-popular .komi-discovery-card');
      const episode = page.locator('.komi-home-updated .komi-home-release-card');
      assert.equal(await title.locator('strong').textContent(), 'Монолог фармацевта 3');
      assert.equal(await title.locator('small').textContent(), '2026 · Сериал · 9 сер.');
      assert.equal(await title.getAttribute('href'), '/anime/45211');
      assert.equal(await episode.getAttribute('href'), '/anime/45211');
      const article = page.locator('[data-komi-home-card]');
      const overlay = article.locator('.komi-poster-overlay');
      assert.equal(await overlay.locator('button').count(),0,'initial poster does not mount Play');
      await title.hover();
      assert.equal(await overlay.locator('button').count(),0,'pointer hover does not mount Play');
      const episodeWatch = page.locator('.komi-home-updated .komi-release-watch');
      assert.equal(await episodeWatch.getAttribute('href'), '/anime/45211?episode=9#player');
      assert.equal(await episodeWatch.isVisible(), false);
      for (const card of [title, episode]) {
        await card.hover();
        assert.equal(await card.evaluate(node => node.matches(':hover')), true);
        assert.equal(await card.evaluate(decoration), 'none');
        assert.equal(await card.locator('strong').evaluate(decoration), 'none');
        await page.keyboard.press('Tab');
        await card.focus();
        assert.equal(await card.evaluate(node => node.matches(':focus-visible') &&
          getComputedStyle(node).outlineStyle !== 'none'), true);
        if (card === episode) {
          assert.equal(await episodeWatch.isVisible(), true);
          await page.keyboard.press('Tab');
          assert.equal(await episodeWatch.evaluate(link => link === document.activeElement), true);
        }
      }
      const all = page.getByRole('link', { name: 'Все обновления' });
      await all.hover();
      assert.equal(await all.evaluate(decoration), 'underline');
      const watch = article.getByRole('button', { name: 'Смотреть: Монолог фармацевта 3', includeHidden: true });
      const opacity = () => overlay.evaluate(el=>getComputedStyle(el).opacity);
      const add = article.getByRole('button', { name: 'Войти, чтобы добавить в список: Монолог фармацевта 3' });
      assert.equal(await opacity(), '0');
      await title.hover();
      assert.equal(await opacity(), '0');
      assert.equal(await article.locator('.komi-poster-details').count(), 0);
      assert.equal(await article.getByRole('link').count(), 1, 'the title link is not repeated in the overlay');
      await add.click();
      assert.equal(await page.evaluate(() => window.authPrompt[0]), 'login');
      assert.equal(page.url(), origin + '/');
      await all.hover();
      await all.focus();
      await page.keyboard.press('Tab');
      await title.focus();
      assert.equal(await title.evaluate(node => node.matches(':focus-visible')), true);
      assert.equal(await opacity(), '1');
      assert.equal(await overlay.locator('button').count(),1);
      await page.keyboard.press('Tab');
      assert.equal(await watch.evaluate(el => el === document.activeElement), true, await page.evaluate(() => document.activeElement.outerHTML.slice(0,200)));
      await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(() => window.watchRequest), '45211');
      await title.press('Enter');
      await page.waitForURL(origin + '/anime/45211');
    } finally { await browser.close(); }
  });
