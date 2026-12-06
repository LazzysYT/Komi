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
        '</section>' + recent + '</div></main></body>';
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
      assert.equal(await episode.getAttribute('href'), '/anime/45211?episode=9#player');
      for (const card of [title, episode]) {
        await card.hover();
        assert.equal(await card.evaluate(node => node.matches(':hover')), true);
        assert.equal(await card.evaluate(decoration), 'none');
        assert.equal(await card.locator('strong').evaluate(decoration), 'none');
        await page.keyboard.press('Tab');
        await card.focus();
        assert.equal(await card.evaluate(node => node.matches(':focus-visible') &&
          getComputedStyle(node).outlineStyle !== 'none'), true);
      }
      const all = page.getByRole('link', { name: 'Все свежие серии' });
      await all.hover();
      assert.equal(await all.evaluate(decoration), 'underline');
      await title.press('Enter');
      await page.waitForURL(origin + '/anime/45211');
    } finally { await browser.close(); }
  });
