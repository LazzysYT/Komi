'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

test('RU skips dictionary, UA can retry, cancel and restore after reload', async () => {
  const browser = await chromium.launch({executablePath: process.env.KOMI_CHROME || undefined});
  try {
    const page = await browser.newPage();
    let requests = 0, release;
    const pending = new Promise(resolve => { release = resolve; });
    await page.route('http://localhost/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/') return route.fulfill({contentType:'text/html',body:
        '<html lang="ru"><meta charset="utf-8"><header><div class="komi-top-account"></div></header>' +
        '<p>Добавить в планы</p><script src="/komi-locale.js"></script></html>'});
      if (url.pathname === '/komi-uk.js') {
        requests++;
        if (requests === 1) return route.abort();
        if (requests === 2) await pending;
      }
      if (!['/komi-uk.js','/komi-locale.js'].includes(url.pathname)) return route.abort();
      return route.fulfill({path: url.pathname.slice(1)});
    });
    await page.goto('http://localhost/');
    const ua = page.locator('[data-lang=uk]');
    assert.equal(requests, 0);
    await ua.click();
    await page.waitForSelector('[data-lang=uk][title]');
    await ua.click();
    await ua.click();
    assert.equal(await page.evaluate(()=>localStorage.getItem('komi_lang')), 'uk');
    assert.ok((await page.context().cookies()).some(c=>c.name==='komi_lang'&&c.value==='uk'));
    await page.locator('[data-lang=ru]').click();
    assert.equal(await page.evaluate(()=>localStorage.getItem('komi_lang')), 'ru');
    release();
    await page.waitForFunction(() => !!window.KomiUkrainian);
    assert.equal(await page.locator('p').innerText(), 'Добавить в планы');
    assert.equal(requests, 2);
    await ua.click();
    assert.equal(await page.locator('p').innerText(), 'Додати до планів');
    await page.reload();
    await page.waitForSelector('html[lang=uk]');
    assert.equal(await page.locator('p').innerText(), 'Додати до планів');
    assert.equal(requests, 3);
  } finally { await browser.close(); }
});
