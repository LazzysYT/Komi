'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); } catch {}

const asset = name => path.resolve(__dirname, '..', name);
const markup = `<style>
  body { margin: 0; }
  article { display: block; width: 140px; margin: 180px 20px; }
  a { display: block; height: 160px; }
</style><main id="mainContainer"><div class="komi-home-discovery">
  <article class="komi-editorial-card" data-komi-anime-id="55">
    <a class="komi-discovery-card" href="/anime/55" aria-describedby="title-description">Anime</a>
    <div id="title-description">Episode 4</div><div data-komi-card-panel></div>
  </article>
</div></main>`;
const details = {
  id: 55, title: 'Anime',
  desc: '<script>throw new Error("no");</script><p>A description to show.</p>',
  studios: [{name:'MAPPA <img src=x onerror=alert(1)>'},{name:'Studio B'}]
};
async function fixture(browser, options) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(4000);
  const origin = 'https://komi-preview.test';
  await page.route(origin + '/**', route => {
    const name = new URL(route.request().url()).pathname;
    if (name === '/') return route.fulfill({contentType:'text/html', body:'<!doctype html><meta charset="utf-8">' + markup});
    if (name === '/home-hover-preview.css') return route.fulfill({path:asset('home-hover-preview.css')});
    return route.abort();
  });
  await page.goto(origin);
  for (const name of ['anime-description.js','catalog-quick-actions.js','home-hover-preview.js']) {
    await page.addScriptTag({path: asset(name)});
  }
  await page.evaluate(items => window.KomiHomeHoverPreview.setItems(items), [details]);
  return page;
}

test('desktop preview is delayed; Escape and leaving dismiss it, and the existing status menu still works',
  {skip: !chromium, timeout: 20000}, async () => {
    const browser = await chromium.launch({executablePath:process.env.KOMI_CHROME || undefined});
    try {
      const page = await fixture(browser, {viewport:{width: 1200, height: 700}});
      await page.evaluate(()=>{ window.currentUser={authUserId:'preview-fixture',username:'preview-fixture'}; });
      const link = page.locator('.komi-discovery-card');
      const tooltip = page.getByRole('tooltip');
      assert.equal(await page.locator('link[href*=home-hover-preview]').count(), 0);
      await link.hover();
      await page.waitForTimeout(150);
      assert.equal(await tooltip.count(), 0);
      await tooltip.waitFor({state:'visible'});
      assert.match(await tooltip.textContent(), /Студия · MAPPA <img src=x onerror=alert\(1\)>, Studio B/);
      assert.match(await tooltip.textContent(), /A description to show/);
      assert.equal(await tooltip.locator('img, script').count(), 0);
      assert.equal(await link.getAttribute('aria-describedby'), 'title-description komi-home-card-preview');
      await page.keyboard.press('Escape');
      await tooltip.waitFor({state:'detached'});
      assert.equal(await link.getAttribute('aria-describedby'), 'title-description');
      await page.mouse.move(500,500);
      await link.hover();
      await tooltip.waitFor({state:'visible'});
      await page.mouse.move(500,500);
      await tooltip.waitFor({state:'detached'});
      await page.keyboard.press('Tab');
      await tooltip.waitFor({state:'visible'});
      assert.equal(await link.evaluate(node => document.activeElement === node), true);
      await page.locator('[data-komi-quick-open]').click();
      await tooltip.waitFor({state:'detached'});
      assert.equal(await page.getByRole('button',{name:'Смотрю', exact:true}).isVisible(), true);
      assert.equal(await page.getByRole('button',{name:'В планах', exact:true}).isVisible(), true);
      assert.equal(page.url(), 'https://komi-preview.test/');
    } finally { await browser.close(); }
  });

test('touch opens the original link on one tap without a desktop preview',
  {skip: !chromium, timeout: 20000}, async () => {
    const browser = await chromium.launch({executablePath:process.env.KOMI_CHROME || undefined});
    try {
      const page = await fixture(browser, {viewport:{width:390, height:780}, hasTouch:true, isMobile:true});
      await page.locator('.komi-discovery-card').evaluate(link => link.addEventListener('click', event => {
        event.preventDefault();
        window.fixtureOpened = true;
      }));
      await page.locator('.komi-discovery-card').tap();
      await page.waitForTimeout(450);
      assert.equal(await page.evaluate(() => window.fixtureOpened), true);
      assert.equal(await page.getByRole('tooltip').count(), 0);
      assert.equal(await page.locator('link[href*=home-hover-preview]').count(), 0);
    } finally { await browser.close(); }
  });
