const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const base=process.env.KOMI_TEST_URL||'http://127.0.0.1:8765/';

async function assertCanonicalRoute(page,pathname,view){
  const url=new URL(page.url());
  assert.equal(url.pathname,pathname,'Navigation should use the canonical pathname');
  assert.equal(url.hash,'','Interactive navigation should not leave a legacy route hash');
  assert.equal(await page.evaluate(()=>currentView),view);
}

(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
  try{
    for(const width of [320,375,390,767,768,1440]){
      const page=await browser.newPage({viewport:{width,height:840},deviceScaleFactor:1});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(base,{waitUntil:'domcontentloaded',timeout:45000});
      await page.waitForFunction(()=>!!document.querySelector('link[href^="/komi-genre-moods.css?"]')?.sheet);
      await page.waitForFunction(()=>typeof openAuthModal==='function' && typeof navigate==='function');
      const menu=page.locator('#komiQuickAccess');
      const header=page.locator('.komi-hub-overlay');
      const nav=header.getByRole('navigation',{name:'Основная навигация'});
      const trigger=header.locator('#komiJourneyAccount');
      assert.equal(await page.locator('.komi-mobile-bar').count(),0);
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).filter), 'none');
      assert.equal(await header.locator('.komi-journey-brand img').getAttribute('src'), '/komi-obsidian-mark.svg');
      assert.equal(await page.locator('.komi-side-nav:visible').count(), 0);
      const geometry=await nav.locator('a,button').evaluateAll(elements=>elements.map(element=>({
        label:element.getAttribute('aria-label')||element.textContent.trim(),
        box:element.getBoundingClientRect().toJSON(),
        textWidth:element.clientWidth,
        scrollWidth:element.scrollWidth
      })));
      assert.deepEqual(geometry.map(item=>item.label),width<768
        ? ['Главная','Каталог','Списки','Коллекции','Профиль']
        : ['Главная','Каталог','Мои списки','Коллекции','Watch Party']);
      for(const [index,item] of geometry.entries()){
        assert.ok(item.box.width>=44&&item.box.height>=40&&item.box.left>=0&&item.box.right<=width+1,JSON.stringify(item));
        assert.ok(item.scrollWidth<=item.textWidth+1,JSON.stringify(item));
        if(index>0)assert.ok(geometry[index-1].box.right<=item.box.left+1);
      }
      await trigger.press('Enter');
      await menu.waitFor();
      await page.keyboard.press('Escape');
      await menu.waitFor({state:'hidden'});
      assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);
      await trigger.click();
      const shop = menu.getByRole('link',{name:'Магазин AniCoin',exact:true});
      assert.equal(await shop.count(),1);
      assert.equal(await shop.getAttribute('href'),'/shop');
      assert.equal(await menu.locator('[data-komi-click="watch-party"]:visible').count(),1);
      await menu.locator('#komiProfileMenuLink').click();
      await page.locator('#authModal.active').waitFor();
      assert.ok(await page.locator('#loginFormContainer').isVisible());
      await page.locator('#authModal .modal-close').click();
      await trigger.click();
      await menu.locator('a[href="/collection"]').click();
      await assertCanonicalRoute(page,'/collection','collection');
      await page.locator('.kc-grid .kc-card').first().waitFor();
      const expectedCards=await page.evaluate(()=>window.KomiCollection.roster.length);
      assert.ok(expectedCards>0);
      assert.equal(await page.locator('.kc-grid .kc-card.kc-locked').count(),expectedCards);
      await page.locator('#komiQuickAccess').waitFor({state:'hidden'});
      await trigger.click();
      await menu.waitFor();
      await menu.locator('.stream-settings:not([open]) summary').click();
      const soundToggle=menu.locator('#komiSoundToggle');
      const initialSound=await soundToggle.getAttribute('aria-pressed');
      assert.match(initialSound,/^(true|false)$/);
      await soundToggle.click();
      assert.equal(await soundToggle.getAttribute('aria-pressed'),String(initialSound!=='true'));
      await soundToggle.click();
      assert.equal(await soundToggle.getAttribute('aria-pressed'),initialSound);
      await page.keyboard.press('Escape');
      assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
      await trigger.click();
      await menu.getByRole('button',{name:'Партнёры',exact:true}).click();
      await assertCanonicalRoute(page,'/partners','partners');
      await trigger.click();
      await menu.getByRole('link',{name:'Календарь серий'}).click();
      await assertCanonicalRoute(page,'/schedule','schedule');
      await nav.getByRole('link',{name:'Каталог'}).click();
      await assertCanonicalRoute(page,'/catalog','catalog');
      await nav.getByRole('link',{name:width<768?'Списки':'Мои списки',exact:true}).click();
      await page.locator('.komi-journey-library h1').waitFor();
      assert.equal(new URL(page.url()).hash,'#mine');
      await nav.getByRole('link',{name:'Главная'}).click();
      await assertCanonicalRoute(page,'/','home');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
      assert.equal(errors.length,0,'Unexpected page error at '+width+': '+errors.join('; '));
      console.log('PASS mobile navigation '+width,JSON.stringify(geometry));
      await page.close();
    }
    for(const viewport of [{width:667,height:375},{width:568,height:320}]){
      const page=await browser.newPage({viewport,hasTouch:true,isMobile:true,deviceScaleFactor:1,reducedMotion:'reduce'});
      await page.goto(base,{waitUntil:'domcontentloaded',timeout:45000});
      const trigger=page.locator('#komiJourneyAccount');
      await trigger.tap();
      await page.locator('.komi-hub-tools-panel a[href="/collection"]').tap();
      await assertCanonicalRoute(page,'/collection','collection');
      await page.locator('.kc-grid .kc-card').first().waitFor();
      await trigger.tap();
      const menu=page.locator('.komi-hub-tools-panel');
      const rect=await menu.boundingBox();
      assert.ok(rect.y>=0&&rect.y+rect.height<=viewport.height,'The modal menu fits within the viewport');
      assert.equal(await page.locator('#komiQuickAccess').evaluate(dialog=>dialog.matches(':modal')),true);
      const scrollBefore=await page.evaluate(()=>scrollY);
      const session=await page.context().newCDPSession(page);
      const x=rect.x+rect.width/2,y=rect.y+rect.height-15;
      await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let i=1;i<=12;i++)await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*(rect.height-30)/12}]});
      await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.waitForFunction(()=>document.querySelector('.komi-hub-tools-panel').scrollTop>40);
      assert.equal(await page.evaluate(()=>scrollY),scrollBefore,'Swipe must scroll the menu, not the collection');
      const sound=menu.locator('#komiSoundToggle');
      const effects=menu.locator('.stream-settings');
      if(!await effects.evaluate(el=>el.open)) await effects.locator('summary').press('Enter');
      const before=await sound.getAttribute('aria-pressed');
      await sound.tap();
      assert.equal(await sound.getAttribute('aria-pressed'),String(before!=='true'));
      console.log('PASS landscape menu touch '+viewport.width+'x'+viewport.height);
      await page.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
