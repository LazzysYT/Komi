'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.KOMI_TEST_URL || 'http://127.0.0.1:8765';

(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.KOMI_CHROME ? { executablePath: process.env.KOMI_CHROME } : {})
  });
  try {
    for (const width of [320, 390, 767, 768, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: 830 },
        reducedMotion: width === 320 ? 'reduce' : 'no-preference'
      });
      await page.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin
        ? route.continue() : route.abort());
      await page.addInitScript(() => { Date.now = () => Date.parse('2026-12-15T12:00:00Z'); });
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('html.komi-winter .komi-winter-toggle', { state: 'attached' });
      await page.waitForFunction(() => document.querySelector('link[href^="/komi-genre-moods.css?"]')?.sheet);
      const cases = await page.evaluate(async () => {
        const root = document.documentElement;
        const avatar = document.querySelector('.komi-side-account > #sidebarAvatarIcon');
        const button = avatar.parentElement;
        const rect = element => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height };
        };
        function measure() {
          const target = avatar.firstElementChild;
          root.classList.remove('komi-winter');
          const plain = { avatar: rect(avatar), media: rect(target), button: rect(button) };
          root.classList.add('komi-winter');
          const cap = getComputedStyle(avatar, '::after');
          const logo = getComputedStyle(document.querySelector('.komi-side-logo'), '::after');
          return {
            plain, winter: { avatar: rect(avatar), media: rect(target), button: rect(button) },
            position: getComputedStyle(avatar).position,
            cap: cap.backgroundImage, logo: logo.backgroundImage, pointerEvents: cap.pointerEvents,
            capVisible: parseFloat(cap.height) > 0
          };
        }
        const guest = measure();
        const image = new Image();
        image.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        await image.decode();
        avatar.replaceChildren(image); // Same child swap used by account hydration.
        return { guest, image: measure() };
      });
      for (const [kind, state] of Object.entries(cases)) {
        assert.deepEqual(state.winter, state.plain, `${width}px ${kind}: winter must not move the avatar, image or button`);
        assert.equal(state.position, 'static');
        const { avatar, button } = state.winter;
        assert.ok(avatar.width > 0 && Math.abs(avatar.x + avatar.width / 2 - button.x - button.width / 2) < 1,
          `${width}px ${kind}: avatar must be horizontally centered in the profile button`);
        assert.ok(avatar.y >= button.y && avatar.y + avatar.height <= button.y + button.height + 1,
          `${width}px ${kind}: avatar stays inside the profile button`);
        assert.ok(state.capVisible && state.cap.startsWith('url("data:image/svg+xml,'),
          'Layered snow stays visible on the avatar');
        assert.equal(state.cap, state.logo, 'Avatar and logo share the same winter art');
        assert.equal(state.pointerEvents, 'none');
      }
      const snow = page.locator('.komi-winter-snow');
      if (width === 320) assert.equal(await snow.isVisible(), false, 'Reduced motion disables falling snow');
      else {
        assert.equal(await snow.isVisible(), true);
        await page.locator('.komi-winter-toggle').evaluate(button => button.click());
        assert.equal(await snow.isVisible(), false, 'Snow toggle hides falling snow');
        assert.equal(await page.locator('html.komi-winter').count(), 1, 'Snow toggle retains the seasonal caps');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await snow.waitFor({ state: 'attached' });
        assert.equal(await snow.isVisible(), false, 'Snow preference persists through reload');
      }
      console.log(`Winter avatar and snow verified at ${width}px`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
