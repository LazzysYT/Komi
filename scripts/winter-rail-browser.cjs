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
    for (const width of [320, 375, 390, 767, 768, 1274, 1440]) {
      const page = await browser.newPage({
        viewport: { width, height: 830 },
        reducedMotion: width === 320 ? 'reduce' : 'no-preference'
      });
      await page.route('**/*', routeOffline);
      await page.addInitScript(() => { Date.now = () => Date.parse('2026-12-15T12:00:00Z'); });
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('html.komi-winter', { state: 'attached' });
      await page.waitForFunction(() => document.querySelector('link[href^="/komi-genre-moods.css?"]')?.sheet);
      const brand = await page.evaluate(() => {
        const root = document.documentElement;
        const logo = document.querySelector('.komi-journey-brand');
        const measure = () => ({
          logo: logo.querySelector('img').getBoundingClientRect().toJSON(),
          mainTop: document.getElementById('mainContainer').getBoundingClientRect().top
        });
        root.classList.remove('komi-winter');
        const plain = measure();
        root.classList.add('komi-winter');
        const cap = getComputedStyle(logo, '::after');
        return {
          plain, winter: measure(), cap: cap.backgroundImage, pointerEvents: cap.pointerEvents,
          capVisible: cap.content !== 'none' && parseFloat(cap.height) > 0
        };
      });
      assert.equal(brand.winter.logo.width, brand.plain.logo.width);
      assert.equal(brand.winter.logo.height, brand.plain.logo.height);
      assert.equal(brand.winter.mainTop, brand.plain.mainTop, 'The seasonal shortcut must not push down the home banner');
      assert.ok(brand.winter.logo.width > 0);
      assert.equal(brand.capVisible,false,'No seasonal decorations on the logo');
      assert.equal(await page.getByRole('navigation', {name:'Основная навигация'}).count(),1);
      assert.equal(await page.locator('#komiJourneyAccount:visible').count(),1);
      assert.equal(await page.locator('#sideFriendsBtn').isVisible(), false);
      const snow = page.locator('.komi-winter-snow');
      const jump = page.locator('#komiQuickAccess').getByRole('link', { name: 'Зимняя подборка', exact: true });
      assert.equal(await jump.isVisible(), false, 'The winter link does not appear in the toolbar');
      const winterInset = await page.locator('#winter-picks h2').evaluate(el => {
        const hero = document.querySelector('#heroSlider .hero-slide.active .komi-home-hero-content');
        return Math.abs(el.getBoundingClientRect().left - hero.getBoundingClientRect().left);
      });
      assert.ok(winterInset <= 1, 'Winter heading shares the banner text inset');

      const menuTrigger = page.locator('#komiJourneyAccount');
      const friendsButton = page.getByRole('button', { name: 'Люди и друзья', exact: true });
      await menuTrigger.click();
      await jump.waitFor();
      await page.locator('details:has(.komi-winter-toggle):not([open]) > summary').click();
      const snowToggle = page.getByRole('button', {name:'Снегопад'});
      const flakes = snow.locator('.komi-winter-flake');
      if (width === 320) {
        assert.equal(await snowToggle.count(),0);
        assert.equal(await flakes.count(),0);
      } else {
        assert.equal(await snowToggle.getAttribute('aria-pressed'),'false');
        assert.equal(await flakes.count(),0);
        await snowToggle.click();
        assert.equal(await snowToggle.getAttribute('aria-pressed'),'true');
        assert.equal(await flakes.count(),width<768?6:12);
        const styles = await flakes.evaluateAll(elements=>elements.map(el=>{
          const css=getComputedStyle(el);
          return {color:css.backgroundColor,opacity:Number(css.opacity),size:parseFloat(css.width)};
        }));
        assert.ok(styles.every(({color,opacity,size})=>color==='rgb(228, 228, 231)'&&opacity>=.15&&opacity<=.25&&size>0&&size<=2.5));
        assert.equal(await snow.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
        if (width === 375 || width === 390 || width === 1440) {
          await snowToggle.click();
          assert.equal(await snowToggle.getAttribute('aria-pressed'),'false');
          assert.equal(await flakes.count(),0);
          assert.equal(await page.evaluate(()=>localStorage.getItem('komi-winter-snow')),'off');
        }
      }
      await page.keyboard.press('Escape');
      await friendsButton.click();
      const drawer = page.locator('#komiFriendsDrawer');
      await drawer.getByText('Аккаунтов онлайн: 5').waitFor();
      assert.equal(await drawer.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(24, 24, 31)');
      await drawer.getByRole('button', { name: 'Закрыть' }).click();
      assert.equal(await friendsButton.evaluate(element => document.activeElement === element), true);
      if (width === 1274) {
        await menuTrigger.click();
        await jump.press('Enter');
        assert.equal(await page.locator('#komiQuickAccess').isVisible(), false);
        await page.waitForURL('**/#winter-picks');
        await page.locator('#winter-picks-rail').waitFor();
        assert.equal(await page.locator('#winter-picks .komi-winter-weekly').count(), 0);
        await page.waitForFunction(() => document.activeElement?.id === 'winter-picks');
        await friendsButton.click();
        assert.notEqual(await drawer.getAttribute('aria-hidden'), 'true');
        await page.locator('#komiFriendsDrawer').getByText('Аккаунтов онлайн: 5').waitFor();
        await page.locator('#komiFriendsDrawer').getByRole('button', { name: 'Закрыть' }).click();
        assert.equal(await drawer.getAttribute('aria-hidden'), 'true');
      }
      if (width === 320 || width === 375 || width === 390 || width === 1440) {
        const hero = page.locator('.komi-home-hero');
        assert.equal(await hero.locator('.hero-dot').count(), 5);
        assert.equal(await hero.locator('[data-komi-promo],[data-komi-hero-video]').count(),0);
        assert.equal(await flakes.count(),0);
        await menuTrigger.click();
        await jump.press('Enter');
        await page.waitForURL('**/#winter-picks');
        const shelf = page.getByRole('region', { name: 'Зимняя подборка' });
        const picksRail = shelf.locator('.komi-home-rail');
        const cards = picksRail.getByRole('link');
        await cards.last().waitFor();
        const routes = await cards.evaluateAll(links => links.map(link => link.getAttribute('href')));
        assert.deepEqual(routes, ['34798', '759', '55866', '35839', '4224', '55115', '31043', '7311',
          '52173', '12355', '36028', '16417', '1689', '1530', '18245', '35838'].map(id => '/anime/' + id));
        assert.equal(await shelf.locator('.komi-home-subtitle').textContent(), `${routes.length} аниме для длинных зимних вечеров`);
        assert.ok((await hero.boundingBox()).y < -23, 'The hero scrolls away when the collection opens');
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
        await page.waitForFunction(() => {
          const heading = document.querySelector('#winter-picks h2').getBoundingClientRect();
          const header = document.querySelector('.komi-hub-overlay').getBoundingClientRect();
          return heading.top >= header.bottom - 1 && heading.top < innerHeight * .45;
        });
        await page.goto(base, { waitUntil: 'domcontentloaded' });
        await page.locator('html.komi-winter').waitFor({state:'attached'});
      }
      if ([320,390,1440].includes(width)) assert.equal(await flakes.count(),0,'Reduced motion and saved off preference survive reload');
      console.log(`Winter collection and monochrome snow verified at ${width}px`);
      await page.close();
    }
    const expired = await browser.newPage();
    await expired.route('**/*', routeOffline);
    await expired.addInitScript(() => { Date.now = () => Date.parse('2027-01-15T00:00:00+02:00'); });
    await expired.goto(base, { waitUntil: 'domcontentloaded' });
    await expired.waitForSelector('.komi-home-discovery:not([data-komi-boot-preview]) .hero-slide.active', { state: 'attached' });
    assert.equal(await expired.locator('html.komi-winter, #winter-picks, [data-komi-promo="winter-picks"]').count(), 0);
    assert.equal(await expired.getByRole('link', { name: 'Зимняя подборка', exact: true }).count(), 0);
    assert.equal(await expired.locator('.komi-winter-snow').count(),0);
    assert.equal(await expired.getByRole('button', {name:'Снегопад'}).count(),0);
    await expired.close();
    console.log('The seasonal shelf expires without adding a promotional slide');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
