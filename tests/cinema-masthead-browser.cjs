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
    for (const [width,height] of [[320,700],[390,844],[768,800],[1024,768],[1280,800],[1536,880],[1920,960],[2560,1050]]) {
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
      for(const [role,name] of [['link','Календарь'],['button','Друзья'],['link','Магазин'],['button','Смотреть вместе']])
        assert.equal(await nav.getByRole(role,{name,exact:true}).isVisible(),true,`missing ${name} at ${width}`);
      for(const name of ['Открыть кошелёк AniCoin','Уведомления'])
        assert.equal(await header.getByRole('button',{name}).isVisible(),false,'guest should not see personal controls');
      assert.equal(await nav.locator(':is(a,button):visible:not(:has(svg))').count(),0);
      assert.equal(await nav.locator(':is(a,button):visible').evaluateAll(es=>es.every(e=>e.getAttribute('aria-label') && e.clientWidth>=50 && e.clientHeight>=50 && e.firstElementChild.getBoundingClientRect().width>=26)),true);
      assert.equal(await header.getByRole('button',{name:'Войти',exact:true}).locator('svg').count(),1);
      const target = nav.getByRole('link',{name:width>=768?'Каталог':'Календарь',exact:true});
      const tooltip = () => target.evaluate(el => {
        const css=getComputedStyle(el,'::after');
        return {show:css.display!=='none',name:css.content};
      });
      assert.equal((await tooltip()).show,false);
      await target.hover();
      assert.deepEqual(await tooltip(),{show:true,name:JSON.stringify(width>=768?'Каталог':'Календарь')});
      if(process.env.KOMI_TOOLTIP_PNG && width===1536)
        await page.screenshot({path:process.env.KOMI_TOOLTIP_PNG,clip:{x:0,y:0,width:800,height:130}});
      await page.keyboard.press('Escape');
      assert.equal((await tooltip()).show,false);
      await page.mouse.move(width-1,300);
      await page.keyboard.press('Tab');
      await target.focus();
      assert.equal((await tooltip()).show,true);
      await page.keyboard.press('Escape');
      assert.equal((await tooltip()).show,false);
      const trigger = header.locator('#komiQuickAccessTrigger');
      await trigger.focus();
      await page.keyboard.press('Enter');
      const dialog = page.locator('#komiQuickAccess[open]');
      assert.ok(await dialog.evaluate(e => e.matches(':modal')));
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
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
        assert.ok(s.slider[1] >= s.head[3]-1,'header covers banner');
        assert.ok(s.slider[0]<=2 && s.slider[2]>=width-2,`banner leaves side gutters at ${width}: ${s.slider}`);
        assert.ok(s.shelf && s.shelf[0]>=12 && s.shelf[0]<=28,`shelf should have only a readable inset at ${width}: ${s.shelf}`);
        assert.ok(s.slider[4] >= (width>=768?489:389),'banner undersized');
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
      const wallet = header.getByRole('button',{name:'Открыть кошелёк AniCoin'});
      assert.ok(await wallet.locator('svg.komi-anicoin-mark').isVisible());
      assert.equal(await wallet.locator('span').textContent(),'10 355');
      assert.equal(await header.locator(':scope > .komi-header-community a[href*="#winter-picks"]').count(),0);
      geometry(await inspect());
      const friends=nav.getByRole('button',{name:'Друзья',exact:true});
      await friends.click();
      const drawer=page.locator('#komiFriendsDrawer.open');
      await drawer.waitFor();
      assert.equal(await friends.getAttribute('aria-expanded'),'true');
      await drawer.getByRole('button',{name:'Закрыть',exact:true}).click();
      assert.equal(await friends.getAttribute('aria-expanded'),'false');
      assert.ok(await friends.evaluate(e=>e===document.activeElement));
      await nav.getByRole('link',{name:'Магазин',exact:true}).click();
      await page.waitForURL('**/shop');
      assert.equal(await header.evaluate(e=>getComputedStyle(e).position),'relative');
      console.log(`PASS ${width}×${height}: navigation, modal, anonymous and signed-in layout`);
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error=>{ console.error(error); process.exitCode=1; });
