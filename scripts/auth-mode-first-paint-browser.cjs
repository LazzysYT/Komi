'use strict';
// Browser regression: opening either auth mode does not require deferred CSS.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.KOMI_TEST_URL || 'http://127.0.0.1:8765/';
(async () => {
  const browser = await chromium.launch({
    headless:true,
    ...(process.env.KOMI_CHROME ? { executablePath:process.env.KOMI_CHROME } : {})
  });
  try {
    for (const width of [375, 1440]) {
      const page = await browser.newPage({ viewport:{ width, height:820 } });
      await page.route('https://**/*', route => route.fulfill({ json:{} }));
      await page.route('**/komi.production.css*', route => route.abort());
      await page.goto(base, { waitUntil:'domcontentloaded' });
      await page.waitForFunction(() => typeof openAuthModal === 'function');
      await page.evaluate(() => openAuthModal('login'));
      const modal = page.locator('#authModal');
      const login = modal.getByRole('dialog', { name:'Вход в Komi', exact:true });
      const register = modal.getByRole('dialog', { name:'Регистрация в Komi', exact:true });
      await login.waitFor();
      assert.equal(await login.getByRole('button', { name:'Войти', exact:true }).count(), 1);
      assert.equal(await login.getByRole('button', { name:'Зарегистрироваться', exact:true }).count(), 1);
      assert.equal(await login.getByRole('textbox', { name:'Никнейм', exact:true }).count(), 0);
      await login.getByRole('button', { name:'Зарегистрироваться', exact:true }).click();
      await register.waitFor();
      assert.equal(await register.getByRole('textbox', { name:'Никнейм', exact:true }).count(), 1);
      assert.equal(await register.getByRole('button', { name:'Создать аккаунт', exact:true }).count(), 1);
      assert.equal(await register.getByRole('button', { name:'Зарегистрироваться', exact:true }).count(), 0);
      await register.getByRole('button', { name:'Войти', exact:true }).click();
      await login.waitFor();
      console.log('PASS auth mode title, fields and switches without deferred CSS', width);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
