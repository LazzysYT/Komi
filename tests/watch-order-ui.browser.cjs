'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.KOMI_CHROME && { executablePath: process.env.KOMI_CHROME }) });
  try {
    for (const width of [320, 390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 690 }, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.setContent('<!doctype html><html lang="ru"><body style="margin:0;background:#09090b"><div id="watchModal"><div id="watchModalContent" style="max-width:1100px;margin:auto;padding:12px"></div></div></body></html>');
        await page.addScriptTag({ path: path.join(root, 'anime-details.js') });
        await page.addStyleTag({ path: path.join(root, 'komi-watch-compact-v6.css') });
        await page.evaluate(() => {
          const title = 'Невероятное приключение ДжоДжо: Рыцари звёздной пыли с очень длинным названием';
          const format = ['TV', 'TV', 'MOVIE', 'TV', 'TV', 'TV', 'TV', 'TV'];
          const list = format.map((kind, index) => ({
            id: 1000 + index, idMal: 30000 + index, format: kind, type: 'ANIME', seasonYear: 2010 + index,
            title: { romaji: title + ' ' + index }, bannerImage: 'https://art.invalid/banner.svg'
          }));
          const extra = { ...list[0], id: 2000, idMal: 90009, title: { romaji: 'Побочная история' } };
          const details = item => {
            const index = list.indexOf(item);
            return { ...item, relations: { edges: [
              ...(index > 0 ? [{ relationType: 'PREQUEL', node: list[index - 1] }] : []),
              ...(index + 1 < list.length ? [{ relationType: 'SEQUEL', node: list[index + 1] }] : []),
              ...(item === list[4] ? [{ relationType: 'SIDE_STORY', node: extra }] : [])
            ] } };
          };
          window.komiSafeUrl = value => /^https:\/\//.test(String(value)) ? value : '';
          window.escapeFriendHtml = value => value;
          window.animeList = list.map(item => ({ id: String(item.idMal), title: item.title.romaji, banner: item.bannerImage }));
          const show = async (index, seasons = [1], mode = 'ok') => {
            window.komiActiveSeason = 1;
            window.fetch = async (_, options) => {
              if (mode === 'failed') return { ok: false, status: 503 };
              const id = JSON.parse(options.body).variables.id;
              const found = list.find(item => item.id === id || item.idMal === id);
              return { ok: true, json: async () => ({ data: { Media: mode === 'single' ? { ...found, relations: { edges: [] } } : details(found) } }) };
            };
            document.getElementById('watchModalContent').innerHTML = '<div class="komi-watch-stage"><video></video></div>' + animeDetailsMarkup(animeList[index]);
            window.originalVideo = document.querySelector('video');
            await renderAnimeExtras(animeList[index], seasons);
          };
          window.openWatchModal = (...args) => { window.opened = args; };
          window.showOrderTest = show;
        });
        await page.route('https://art.invalid/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="100%" height="100%" fill="#734799"/></svg>' }));
        await page.evaluate(() => showOrderTest(4));
        const section = page.locator('#komiAnimeRelations');
        const disclosure = section.locator('details.kw-panel');
        const summary = disclosure.locator('> summary');
        const stage = page.locator('.komi-watch-stage');
        const list = section.locator('ol.kw-timeline');
        assert.equal(await section.isVisible(), true);
        assert.equal(await disclosure.evaluate(el => el.open), false);
        assert.equal(await list.isVisible(), false);
        assert.equal(await stage.evaluate(el => el.previousElementSibling.id), 'komiAnimeRelations');
        assert.equal(await page.evaluate(() => document.querySelector('video') === originalVideo), true);
        assert.equal(await summary.locator('.kw-count').innerText(), 'Частей: 8');
        await summary.focus();
        await page.keyboard.press('Enter');
        assert.equal(await list.isVisible(), true);
        assert.equal(await list.locator('li').count(), 8);
        assert.equal(await list.locator('.kw-eyebrow').nth(2).innerText(), 'Фильм');
        assert.equal(await list.locator('.kw-eyebrow').nth(3).innerText(), '3 сезон');
        assert.equal(await list.getByText('Сейчас смотришь', { exact: true }).count(), 1);
        assert.equal(await list.locator('[aria-current=step]').count(), 1);
        assert.equal(await list.evaluate(el => getComputedStyle(el).overflowY), 'visible');
        assert.equal(await list.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
        assert.equal(await section.evaluate(el => el.getBoundingClientRect().right <= innerWidth), true);
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/anime/30000#player');
        await page.keyboard.press('Enter');
        assert.deepEqual(await page.evaluate(() => opened), ['30000']);
        assert.equal(await section.locator('.kw-extra a').isVisible(), false);
        await section.locator('.kw-extra summary').click();
        const extra = section.locator('.kw-extra a');
        assert.equal(await extra.getAttribute('href'), 'https://anilist.co/anime/2000');
        assert.equal(await extra.getAttribute('target'), '_blank');
        await summary.focus();
        await page.keyboard.press('Space');
        assert.equal(await list.isVisible(), false);
        await page.evaluate(() => showOrderTest(1,[1,2],'failed'));
        await summary.click();
        assert.match(await section.locator('.kw-status').innerText(), /временно недоступны/);
        await section.getByRole('button', {name:/2 сезон/}).click();
        assert.deepEqual(await page.evaluate(() => opened), ['30001',2,0]);
        await page.evaluate(() => showOrderTest(2,[1],'single'));
        assert.equal(await section.isVisible(), false);
        assert.deepEqual(errors, []);
        console.log('PASS watch order: ' + width + 'px, playback unchanged, keyboard and links, full-length chain, optional entries, no scroll trap, upstream failure');
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
