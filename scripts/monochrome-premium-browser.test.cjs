'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const repo = path.resolve(__dirname, '..');
const origin = 'https://komi-premium-design.test';
const porcelain = 'rgb(244, 244, 246)';
const ink = 'rgb(9, 9, 13)';

test('Premium offer and checkout use the monochrome palette and preserve plan selection', { timeout: 30000 }, async () => {
  const browser = await chromium.launch({
    executablePath: process.env.KOMI_CHROMIUM || process.env.KOMI_CHROME || undefined
  });
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
      try {
        const writes = [];
        await page.route('**/*', route => {
          const request = route.request();
          const url = new URL(request.url());
          if (request.method() !== 'GET') writes.push(url.pathname);
          if (url.origin !== origin || request.method() !== 'GET') return route.abort();
          const target = path.resolve(repo, url.pathname === '/premium' ? 'premium.html' : url.pathname.slice(1));
          if (!target.startsWith(repo + path.sep) || !fs.statSync(target, { throwIfNoEntry: false })?.isFile()) {
            return route.fulfill({ status: 404 });
          }
          return route.fulfill({ path: target });
        });
        await page.goto(origin + '/premium');
        // Only expose the real offer to the fixture: no account, promo, or payment calls.
        await page.locator('#premium-offer').evaluate(element => { element.hidden = false; });
        const checkout = page.locator('#premium-checkout');
        assert.deepEqual(await checkout.evaluate(element => {
          const { backgroundColor, color, borderTopColor, boxShadow } = getComputedStyle(element);
          return { backgroundColor, color, borderTopColor, boxShadow };
        }), { backgroundColor: porcelain, color: ink, borderTopColor: porcelain, boxShadow: 'none' });
        assert.equal(await page.locator('.komi-premium-matrix thead th').first().evaluate(el => getComputedStyle(el).color), porcelain);
        assert.equal(await page.locator('.komi-premium-faq details > div').first().evaluate(el => getComputedStyle(el).color), 'rgb(212, 212, 216)');
        await checkout.hover();
        assert.equal(await checkout.evaluate(el => getComputedStyle(el).boxShadow), 'none');
        await checkout.click();
        const dialog = page.getByRole('dialog', { name: 'Покупка Premium' });
        await dialog.waitFor();
        assert.equal(await dialog.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(18, 18, 24)');
        assert.equal(await dialog.locator('.komi-checkout-primary').evaluate(el => getComputedStyle(el).backgroundColor), porcelain);
        const monthly = dialog.locator('[data-komi-plan="monthly"]');
        const yearly = dialog.locator('[data-komi-plan="yearly"]');
        assert.equal(await monthly.getAttribute('aria-pressed'), 'true');
        assert.equal(await yearly.getAttribute('aria-pressed'), 'false');
        await yearly.click();
        assert.equal(await monthly.getAttribute('aria-pressed'), 'false');
        assert.equal(await yearly.getAttribute('aria-pressed'), 'true');
        assert.match(await yearly.evaluate(el => getComputedStyle(el).backgroundImage), /linear-gradient/);
        assert.match(await dialog.locator('.komi-checkout-summary strong').innerText(), /год/);
        const bounds = await dialog.boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width, `dialog overflows at ${width}px`);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.deepEqual(writes, []);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});
