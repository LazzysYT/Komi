'use strict';
// Start a local static server first. No real sign-in or database requests.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.KOMI_TEST_URL || 'http://127.0.0.1:8765/';
(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.KOMI_CHROME ? { executablePath: process.env.KOMI_CHROME } : {})
  });
  try {
    for (const width of [375, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 820 } });
      await page.route('https://**/*', route => route.fulfill({ json: {} }));
      await page.goto(base, { waitUntil:'domcontentloaded' });
      await page.waitForFunction(() => typeof renderHeaderUser === 'function' && typeof toggleNotifications === 'function');
      const panel = page.locator('#notifDropdown');
      const trigger = page.locator('#komiHeaderNotifications');
      const assertClosed = async () => {
        assert.equal(await panel.isVisible(), false);
        assert.equal(await panel.evaluate(node => node.hidden), true);
        assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
      };
      await assertClosed();
      assert.equal(await trigger.isVisible(), false);
      await page.evaluate(() => {
        _supabase = null;
        currentUser = { username: 'notifications_fixture', authUserId: 'fixture-owner' };
        renderHeaderUser();
        accountNotifications = { owner:'fixture-owner', rows:[{
          id:1, message:'Тестовое уведомление', created_at:'2026-12-01T09:00:00Z'
        }], count:1 };
        updateNotificationsUI();
        const outside = document.createElement('button');
        outside.type = 'button';
        outside.id = 'fixture-outside-notifications';
        outside.textContent = 'Вне панели';
        outside.style.cssText = 'position:fixed;left:6px;bottom:90px;z-index:9999';
        document.body.append(outside);
      });
      await assertClosed();
      await trigger.click();
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
      assert.equal(await panel.getByText('Тестовое уведомление').isVisible(), true);
      await page.waitForFunction(() => !document.getElementById('notifDropdown').getAnimations().length);
      const rect = await panel.boundingBox();
      assert.ok(rect.width >= Math.min(width - 40, 340) && rect.x >= 0 && rect.x + rect.width <= width, JSON.stringify(rect));
      const read = panel.getByRole('button', { name:'Отметить прочитанными' });
      await read.focus();
      await page.keyboard.press('Escape');
      await assertClosed();
      assert.equal(await trigger.evaluate(node => document.activeElement === node), true);
      await trigger.click();
      assert.equal(await panel.isVisible(), true);
      await page.locator('#fixture-outside-notifications').click();
      await assertClosed();
      await trigger.click();
      assert.equal(await panel.isVisible(), true);
      await trigger.click();
      await assertClosed();
      await trigger.click();
      await page.evaluate(() => {
        clearKomiAccountData(currentUser);
        currentUser = null;
        renderHeaderUser();
      });
      await assertClosed();
      assert.equal(await trigger.isVisible(), false);
      console.log('PASS notification panel: disclosure state, width, Escape + focus, outside tap, second click, sign-out', width);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
