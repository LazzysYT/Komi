'use strict';
const { chromium } = require(process.env.KOMI_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const artRoot = path.join(root, 'assets/hero/daily');
const art = fs.readdirSync(artRoot).find(name => name.startsWith('61316-'));
const baseUrl = 'https://komi-masthead.test';
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.KOMI_CHROME ? { executablePath: process.env.KOMI_CHROME } : {}) });
  try {
    for (const [width,height] of [[320,700],[375,812],[390,844],[768,800],[1440,900],[1024,768],[1280,800],[1536,880],[1920,960],[2560,1050]]) {
      const page = await browser.newPage({viewport:{width,height},reducedMotion:'reduce'});
      await page.route('**/*', route => {
        const u = new URL(route.request().url());
        if (u.origin !== baseUrl) {
          if (u.hostname === 's4.anilist.co' && u.pathname.includes('/banner/'))
            return route.fulfill({path:path.join(artRoot,art)});
          return route.abort();
        }
        const file = path.join(root, u.pathname === '/' ? 'index.html' : u.pathname);
        return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({path:file}) : route.abort();
      });
      await page.goto(baseUrl,{waitUntil:'load'});
      await page.locator('#mainContainer .hero-slide.active').waitFor();
      const header = page.locator('header.komi-hub-overlay');
      const nav = header.getByRole('navigation',{name:'Основная навигация'});
      const shop = header.locator('.komi-journey-nav a[data-komi-route="shop"]');
      const trigger = header.locator('#komiJourneyAccount');
      assert.equal(await page.locator('.komi-mobile-bar,.komi-side-nav').count(),0);
      assert.equal(await header.evaluate(el=>getComputedStyle(el).position),'fixed');
      assert.equal(await shop.count(),0);
      const primary = nav;
      const names = width<768 ? ['Главная','Каталог','Списки','Коллекции','Профиль'] : ['Главная','Каталог','Мои списки','Коллекции','Watch Party'];
      for(const name of names)
        assert.ok(await primary.getByRole(name==='Watch Party'||name==='Профиль'?'button':'link',{name,exact:true}).isVisible(),`missing ${name} at ${width}`);
      assert.equal(await header.locator('#komiHeaderNotifications,#komiHeaderAniCoin').filter({visible:true}).count(),0);
      assert.equal(await primary.locator(':is(a,button):visible:not(:has(svg))').count(),0);
      assert.ok(await primary.locator(':is(a,button):visible').evaluateAll(es=>es.every(e=>e.clientHeight>=40)));
      const target = primary.getByRole('link',{name:'Каталог',exact:true});
      await page.keyboard.press('Tab');
      await target.focus();
      assert.equal(await target.evaluate(e=>e.matches(':focus-visible')),true);
      await trigger.focus();
      await page.keyboard.press('Enter');
      const dialog = page.locator('#komiQuickAccess[open]');
      assert.ok(await dialog.evaluate(e => e.matches(':modal')));
      assert.ok(await dialog.getByRole('link',{name:'Магазин AniCoin',exact:true}).isVisible());
      assert.ok(await dialog.getByRole('link',{name:'Календарь серий',exact:true}).isVisible());
      if(width<768) assert.ok(await dialog.getByText('Watch Party',{exact:true}).first().isVisible());
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      assert.equal(await header.getByRole('link',{name:'Магазин AniCoin',exact:true}).count(),0);
      assert.ok(await trigger.evaluate(e => e === document.activeElement));
      const inspect = () => page.evaluate(() => {
        const h = document.querySelector('.komi-hub-overlay');
        const slider = document.querySelector('#mainContainer .komi-home-hero #heroSlider');
        const rect = e => e && [...['left','top','right','bottom','height'].map(k=>e.getBoundingClientRect()[k])];
        const selectors = ['.komi-journey-brand','.komi-top-account','.search-container','.komi-hub-tools','.komi-journey-nav'];
        return {head:rect(h),slider:rect(slider),overflow:document.documentElement.scrollWidth>innerWidth+1,
          shelf:rect(document.querySelector('.komi-home-updated .komi-home-heading')),
          title:rect(slider.querySelector('.hero-slide.active h2')), buttons:rect(slider.querySelector('.hero-slide.active .hero-buttons')),
          parts:selectors.flatMap(s=>{const e=h.querySelector(s);return e?.getClientRects().length?[[s,rect(e)]]:[]})};
      });
      function geometry(s) {
        assert.ok(!s.overflow,`page overflow at ${width}`);
        assert.ok(s.title[1] >= s.head[3]-1 && (width>=768 || s.slider[1]>=s.head[3]-1),'header covers content');
        assert.ok(s.slider[0]<=2 && s.slider[2]>=width-2,`banner leaves side gutters at ${width}: ${s.slider}`);
        assert.ok(s.shelf && s.shelf[0]>=12 && s.shelf[0]<=Math.max(28,width*.05),`shelf should have only a readable inset at ${width}: ${s.shelf}`);
        assert.ok(s.slider[4] >= (width>=768?455:371) && s.slider[4] <= (width>=768?721:421),'banner undersized');
        assert.ok(s.title[1]>s.slider[1] && s.buttons[3]<s.slider[3],'title or action clipped');
        for(const [name,r] of s.parts)
          assert.ok(r[0]>=-1 && r[2]<=width+1,`${name} clipped at ${width}`);
        for(let i=0;i<s.parts.length;i++)for(let j=i+1;j<s.parts.length;j++){
          const [a,r]=s.parts[i],[b,t]=s.parts[j];
          assert.ok(r[2]<=t[0]+1 || t[2]<=r[0]+1 || r[3]<=t[1]+1 || t[3]<=r[1]+1,`${a} overlaps ${b} at ${width}`);
        }
      }
      geometry(await inspect());
      if (process.env.KOMI_MASTHEAD_PNG && [390,1920].includes(width)) {
        await trigger.evaluate(e=>e.blur());
        const {slider}=await inspect();
        await page.screenshot({clip:{x:0,y:0,width,height:Math.min(height,Math.ceil(slider[3]+12))},
          path:path.join(process.env.KOMI_MASTHEAD_PNG,`komi-cinema-${width}.png`)});
      }
      // Exercise the maximum rendered account chrome without accessing a real account.
      await page.evaluate(() => {
        const bell=document.querySelector('#komiHeaderNotifications');
        const coin=document.querySelector('#komiHeaderAniCoin');
        bell.hidden=false;bell.style.removeProperty('display');coin.hidden=false;
        document.querySelector('#komiHeaderAniCoinValue').textContent='10 355';
        document.querySelector('#komiJourneyAccount').setAttribute('aria-label','Профиль');
        document.documentElement.classList.add('komi-winter');
      });
      const balance = header.locator('#komiHeaderAniCoin');
      assert.equal(await balance.isVisible(),true);
      assert.equal(await balance.locator('#komiHeaderAniCoinValue').textContent(),'10 355');
      assert.equal(await header.locator(':scope > .komi-header-community a[href*="#winter-picks"]').count(),0);
      geometry(await inspect());
      const friends=header.getByRole('button',{name:'Люди и друзья',exact:true});
      await friends.click();
      const drawer=page.locator('#komiFriendsDrawer.open');
      await drawer.waitFor();
      assert.equal(await friends.getAttribute('aria-expanded'),'true');
      await drawer.getByRole('button',{name:'Закрыть',exact:true}).click();
      assert.equal(await friends.getAttribute('aria-expanded'),'false');
      assert.ok(await friends.evaluate(e=>e===document.activeElement));
      if (width<768) await balance.click();
      else {
        await trigger.click();
        await dialog.getByRole('link',{name:'Магазин AniCoin',exact:true}).click();
      }
      await page.waitForURL('**/shop');
      assert.equal(await header.evaluate(e=>getComputedStyle(e).position),'fixed');
      console.log(`PASS ${width}×${height}: navigation, modal, anonymous and signed-in layout`);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error=>{ console.error(error); process.exitCode=1; });
