'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.KOMI_TEST_URL || 'http://127.0.0.1:8765';

function routeOffline(route) {
  const url = new URL(route.request().url());
  if (url.origin === new URL(base).origin) return route.continue();
  if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('@supabase/supabase-js@')) {
    return process.env.KOMI_TEST_SUPABASE_SDK
      ? route.fulfill({path:process.env.KOMI_TEST_SUPABASE_SDK, contentType:'application/javascript'})
      : route.continue();
  }
  if (url.pathname.endsWith('/rpc/komi_site_presence')) {
    return route.fulfill({json:5, headers:{'access-control-allow-origin':'*'}});
  }
  return route.abort();
}

(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.KOMI_CHROME ? { executablePath: process.env.KOMI_CHROME } : {})
  });
  try {
    for (const width of [320, 390, 767, 768, 1274, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: 830 },
        reducedMotion: width === 320 ? 'reduce' : 'no-preference'
      });
      await page.route('**/*', routeOffline);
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
      const jump = page.getByRole('link', { name: 'Зимняя подборка', exact: true });
      await jump.waitFor();
      await page.waitForFunction(() => Array.from(document.styleSheets).some(sheet => sheet.href?.includes('/komi-winter.css')));
      const winterInset = await page.locator('#winter-picks h2').evaluate(el => {
        const hero = document.querySelector('.hero-slide.active .komi-home-hero-content');
        return Math.abs(el.getBoundingClientRect().left - hero.getBoundingClientRect().left);
      });
      assert.ok(winterInset <= 1, 'Winter heading shares the hero content inset');

      const searchBox = await page.locator('.search-bar').boundingBox();
      const jumpBox = await jump.boundingBox();
      assert.ok(searchBox.x + searchBox.width <= jumpBox.x + 1, `${width}px: search and winter shortcut do not overlap`);
      assert.ok(jumpBox.y + jumpBox.height <= 110 && jumpBox.width >= 44 && jumpBox.height >= 44,
        `${width}px: the winter shortcut is in the header and has a full hit area`);

      const friendsButton = page.locator('#sideFriendsBtn');
      await friendsButton.waitFor();
      const community = await friendsButton.boundingBox();
      const header = await page.locator('.komi-hub-overlay').boundingBox();
      assert.ok(community.width>=44 && community.height>=44 && community.x>=header.x &&
        community.x+community.width<=header.x+header.width+1 &&
        community.y>=header.y && community.y+community.height<=header.y+header.height+1,
        'The community control stays within the header and has a usable hit area');
      assert.ok(searchBox.x+searchBox.width<=community.x+1 || community.x+community.width<=searchBox.x+1,
        'Community and search do not overlap');
      await friendsButton.click();
      const drawer = page.locator('#komiFriendsDrawer');
      await drawer.getByText('Аккаунтов онлайн: 5').waitFor();
      await drawer.getByRole('button', { name: 'Закрыть' }).click();
      assert.equal(await friendsButton.evaluate(element => document.activeElement === element), true);
      if (width === 1274) {
        await jump.press('Enter');
        await page.waitForURL('**/#winter-picks');
        const weekly = page.getByRole('link', { name: /Аниме на снежный вечер Торадора!/ });
        await weekly.waitFor();
        assert.equal(await weekly.getAttribute('href'), '/anime/4224');
        await page.waitForFunction(() => document.activeElement?.id === 'winter-picks');
        await friendsButton.click();
        assert.equal(await friendsButton.getAttribute('aria-expanded'), 'true');
        await page.locator('#komiFriendsDrawer').getByText('Аккаунтов онлайн: 5').waitFor();
        await page.locator('#komiFriendsDrawer').getByRole('button', { name: 'Закрыть' }).click();
        assert.equal(await friendsButton.getAttribute('aria-expanded'), 'false');
      }
      if (width === 320 || width === 390 || width === 1440) {
        const hero = page.locator('.komi-home-hero');
        const winterSlide = hero.locator('[data-komi-promo="winter-picks"]');
        await winterSlide.waitFor({ state: 'attached' });
        assert.equal(await hero.locator('.hero-dot').count(), 6);
        assert.equal(await hero.locator('[data-komi-hero-video]').count(), 0);
        const garland = await hero.evaluate(element => {
          const style = getComputedStyle(element, '::before');
          return { position: style.position, height: style.height, background: style.backgroundImage, mask: style.maskImage };
        });
        assert.equal(garland.position, 'absolute');
        assert.equal(garland.height, '23px');
        assert.match(garland.background, /radial-gradient/);
        assert.match(garland.mask, /linear-gradient/);
        assert.equal(await snow.locator('..').evaluate(element => getComputedStyle(element, '::before').content), 'none');

        await hero.getByRole('button', { name: 'Показать слайд 6' }).click();
        const picksLink = winterSlide.getByRole('link', { name: 'Открыть подборку' });
        await picksLink.waitFor();
        assert.equal(await winterSlide.locator('img').evaluate(img => img.complete && img.naturalWidth === 1280), true);
        assert.ok(await winterSlide.locator('p').evaluate(text => text.scrollHeight <= text.clientHeight + 1),
          'The seasonal copy fits in its reserved space');
        await picksLink.focus();
        await picksLink.press('Enter');
        await page.waitForURL('**/#winter-picks');
        const shelf = page.getByRole('region', { name: 'Зимняя подборка' });
        const picksRail = shelf.locator('.komi-home-rail');
        const cards = picksRail.getByRole('link');
        await cards.last().waitFor();
        const routes = await cards.evaluateAll(links => links.map(link => link.getAttribute('href')));
        assert.deepEqual(routes, ['34798', '759', '55866', '35839', '4224', '55115', '31043', '7311',
          '52173', '12355', '36028', '16417', '1689', '1530', '18245', '35838'].map(id => '/anime/' + id));
        assert.equal(await shelf.locator('.komi-home-subtitle').textContent(), `${routes.length} аниме для длинных зимних вечеров`);
        assert.ok((await hero.boundingBox()).y < -23, 'The garland scrolls away with the banner');
        assert.ok((await shelf.boundingBox()).y >= 0, 'Keyboard navigation reaches the collection');
        if (width >= 768) {
          const back = shelf.getByRole('button', { name: 'Листать назад' });
          const forward = shelf.getByRole('button', { name: 'Листать вперёд' });
          assert.equal(await back.isDisabled(), true);
          assert.equal(await forward.getAttribute('aria-controls'), 'winter-picks-rail');
          await forward.press('Enter');
          await back.and(shelf.locator('[aria-disabled="false"]')).waitFor();
          assert.ok(await picksRail.evaluate(rail => rail.scrollLeft > 0), 'The forward button scrolls the cards');
          await back.press('Enter');
          await back.and(shelf.locator('[aria-disabled="true"]')).waitFor();
          assert.equal(await back.evaluate(button => document.activeElement === button), true);
          await picksRail.evaluate(rail => { rail.scrollLeft = rail.scrollWidth; });
          await forward.and(shelf.locator('[aria-disabled="true"]')).waitFor();
          assert.equal(await back.isDisabled(), false);
        } else {
          assert.equal(await shelf.locator('.komi-home-rail-controls').isVisible(), false);
          const canScroll = await picksRail.evaluate(rail => {
            const y = window.scrollY;
            rail.scrollBy({left: 180, behavior: 'instant'});
            return rail.scrollLeft > 0 && window.scrollY === y &&
              document.documentElement.scrollWidth <= innerWidth;
          });
          assert.equal(canScroll, true, 'The phone rail scrolls within the page width');
        }
        await page.reload({ waitUntil: 'domcontentloaded' });
        await shelf.waitFor();
        await page.waitForFunction(() => document.querySelector('#winter-picks').getBoundingClientRect().top < 100);
        await page.goto(base, { waitUntil: 'domcontentloaded' });
        await snow.waitFor({ state: 'attached' });
      }
      if (width === 320) assert.equal(await snow.isVisible(), false, 'Reduced motion disables falling snow');
      else {
        assert.equal(await snow.isVisible(), true);
        assert.equal(await snow.locator('.komi-winter-flake').count(), width < 768 ? 6 : 12);
        await page.locator('.komi-winter-toggle').evaluate(button => button.click());
        assert.equal(await snow.isVisible(), false, 'Snow toggle hides falling snow');
        assert.equal(await page.locator('html.komi-winter').count(), 1, 'Snow toggle retains the seasonal caps');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await snow.waitFor({ state: 'attached' });
        assert.equal(await snow.isVisible(), false, 'Snow preference persists through reload');
      }
      console.log(`Winter navigation, avatar, snow and community verified at ${width}px`);
      await page.close();
    }
    const expired = await browser.newPage();
    await expired.route('**/*', routeOffline);
    await expired.addInitScript(() => { Date.now = () => Date.parse('2027-01-15T00:00:00+02:00'); });
    await expired.goto(base, { waitUntil: 'domcontentloaded' });
    await expired.waitForSelector('.komi-home-discovery:not([data-komi-boot-preview]) [data-komi-promo="brand-loop"]', { state: 'attached' });
    assert.equal(await expired.locator('html.komi-winter, #winter-picks, [data-komi-promo="winter-picks"]').count(), 0);
    assert.equal(await expired.getByRole('link', { name: 'Зимняя подборка', exact: true }).count(), 0);
    await expired.close();
    console.log('The original carousel promo returns after the winter season');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
