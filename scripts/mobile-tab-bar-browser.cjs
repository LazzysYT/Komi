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
    for(const width of [320,390,767,768,1440]){
      const page=await browser.newPage({viewport:{width,height:840},deviceScaleFactor:1});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(base,{waitUntil:'domcontentloaded',timeout:45000});
      await page.waitForFunction(()=>!!document.querySelector('link[href^="/komi-genre-moods.css?"]')?.sheet);
      await page.waitForFunction(()=>typeof openAuthModal==='function' && typeof navigate==='function');
      const menu=page.locator('.komi-hub-tools-menu');
      const mobile=width<=767;
      const trigger=mobile ? page.locator('#sideMenuBtn') : menu.locator('summary');
      await trigger.waitFor({state:'visible'});
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).filter), 'none',
        'The page root must not desaturate anime artwork');
      const header = page.locator('.komi-hub-overlay');
      assert.equal(await header.evaluate(node=>getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
      assert.equal(await header.evaluate(node=>getComputedStyle(node).position), 'sticky');
      const topMenu = header.locator('#komiQuickAccessTrigger');
      await topMenu.focus();
      await page.keyboard.press('Enter');
      await menu.locator('dialog').waitFor({state:'visible'});
      await page.keyboard.press('Escape');
      await menu.locator('dialog').waitFor({state:'hidden'});
      assert.equal(await topMenu.evaluate(el=>document.activeElement===el),true);
      assert.equal(await header.locator('.komi-journey-brand img').getAttribute('src'), '/icon.svg');
      assert.equal(await page.locator('.komi-icon-rail .komi-side-account').isVisible(), false);
      const state=await page.evaluate(()=>{
        const visible=el=>!!el&&getComputedStyle(el).display!=='none'&&getComputedStyle(el).visibility!=='hidden'&&el.getClientRects().length>0;
        const rail=document.querySelector('.komi-side-nav');
        const children=[...rail.querySelectorAll('.komi-side-button')].filter(visible);
        const extra=document.querySelector('.komi-hub-tools-menu > summary');
        return {
          navCount:children.length,
          labels:children.map(el=>el.getAttribute('aria-label') || el.getAttribute('title')),
          moreVisible:visible(extra),
          railWidth:rail.getBoundingClientRect().width,
          railTop:rail.getBoundingClientRect().top,
          documentWidth:document.documentElement.scrollWidth,
          windowWidth:window.innerWidth,
        };
      });
      assert.equal(await page.locator('#sideListsBtn, .komi-rail-text').count(),0,
        'There must be no sidebar lists shortcut or permanent captions');
      assert.equal(await page.locator('#sideScheduleLink').isVisible(),false);
      if(mobile){
        const geometry=await page.evaluate(()=>{
          const selectors=['#sideHomeBtn','#sideCatalogBtn','#sideMineBtn','#sideMenuBtn'];
          return selectors.map(selector=>{
            const el=document.querySelector('.komi-side-nav '+selector);
            const rect=el.getBoundingClientRect();
            const label=el.querySelector('.komi-rail-tooltip');
            const labelRect=label?.getBoundingClientRect();
            return {selector,left:rect.left,right:rect.right,top:rect.top,
              bottom:rect.bottom,labelLeft:labelRect?.left,labelRight:labelRect?.right,
              labelWidth:label?.clientWidth,scrollWidth:label?.scrollWidth};
          });
        });
        for(let i=0;i<geometry.length;i++){
          const item=geometry[i];
          assert.ok(item.left>=-1 && item.right<=width+1,'Dock button leaves screen: '+JSON.stringify(item));
          assert.ok(item.labelLeft>=item.left-1 && item.labelRight<=item.right+1,
            'Label spills outside its button: '+JSON.stringify(item));
          if(i>0)assert.ok(geometry[i-1].right<=item.left+2,'Adjacent mobile dock items overlap: '+JSON.stringify(geometry));
        }
        // A signed-in notification control must not create a phantom extra
        // grid item, even if account hydration sets it inline.
        await page.evaluate(()=>{
          document.body.classList.add('komi-authenticated');
          document.getElementById('notifBellBtn').style.display='flex';
        });
        assert.equal(await page.locator('#notifBellBtn').isVisible(),false,
          'Signed-in notification bell should remain in the More menu, not overlap the dock');
        await page.evaluate(()=>{
          document.body.classList.remove('komi-authenticated');
          document.getElementById('notifBellBtn').style.removeProperty('display');
        });
        assert.equal(state.navCount,4,'Guest navigation exposes four tabs at '+width+': '+JSON.stringify(state));
        assert.deepEqual(state.labels,['Главная','Каталог','Моё','Меню']);
        assert.equal(state.moreVisible,true,'Mobile header exposes the same main menu');
        assert.ok(state.railWidth<=width+2,'Mobile bar overflows the viewport');
        assert.ok(state.railTop>650,'Mobile navigation must stay at the bottom of the screen');
        assert.equal(await page.getByRole('button',{name:'Войти',exact:true}).count(),1);
        await page.locator('#komiJourneyAccount').click();
        await page.locator('#authModal.active').waitFor({state:'visible'});
        assert.equal(await page.locator('#loginFormContainer').isVisible(),true);
        await page.locator('#authModal .modal-close').click();
        assert.equal(await page.locator('#authModal').evaluate(el=>el.classList.contains('active')),false);
        await trigger.click();
        assert.equal(await menu.evaluate(el=>el.open),true);
        await menu.locator('[data-komi-click="collection"]').waitFor({state:'visible'});
        assert.equal(await menu.locator('.komi-tools-mobile-section:visible').count(),3);
        await menu.locator('[data-komi-click="collection"]').click();
        await assertCanonicalRoute(page,'/collection','collection');
        await page.locator('.kc-grid .kc-card').first().waitFor({state:'visible'});
        const expectedCards=await page.evaluate(()=>window.KomiCollection.roster.length);
        assert.ok(expectedCards>0,'The initial collection series must have a roster');
        assert.equal(await page.locator('.kc-grid .kc-card.kc-locked').count(),expectedCards,
          'Guest collection shows a locked slot for every card in the initial series');
        await trigger.click();
        const soundToggle=menu.locator('#komiSoundToggle');
        assert.equal(await soundToggle.getAttribute('aria-pressed'),'true');
        await soundToggle.click();
        assert.equal(await soundToggle.getAttribute('aria-pressed'),'false');
        await soundToggle.click();
        assert.equal(await soundToggle.getAttribute('aria-pressed'),'true');
        await page.keyboard.press('Escape');
        assert.equal(await menu.evaluate(el=>el.open),false);
        assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
        await trigger.click();
        await menu.locator('[data-komi-click="partners"]').click();
        await assertCanonicalRoute(page,'/partners','partners');
        assert.equal(await menu.evaluate(el=>el.open),false);
        await page.locator('#sideCatalogBtn').click();
        await assertCanonicalRoute(page,'/catalog','catalog');
        await page.locator('#sideMineBtn').click();
        await page.locator('.komi-journey-library h1').waitFor();
        assert.equal(new URL(page.url()).hash,'#mine');
        await page.locator('#sideHomeBtn').click();
        await assertCanonicalRoute(page,'/','home');
      }else{
        assert.equal(state.moreVisible,true,'Desktop retains the shared header menu');
        await trigger.click();
        await menu.locator('dialog').waitFor({state:'visible'});
        assert.equal(await menu.locator('.komi-tools-mobile-section:visible').count(),3);
        assert.equal(state.navCount,0);
        const calendar=menu.getByRole('link',{name:'Календарь серий',exact:true});
        assert.equal(await calendar.getAttribute('href'),'/schedule');
        // The local CI file server does not implement Vercel's /schedule rewrite.
        await page.route(new URL('/schedule',base).href,route=>route.fulfill({
          path:path.join(__dirname,'../index.html'),contentType:'text/html'
        }));
        await calendar.focus();
        await calendar.press('Enter');
        await page.waitForURL('**/schedule');
        await assertCanonicalRoute(page,'/schedule','schedule');
        await page.locator('.komi-journey-nav [data-komi-route="catalog"]').click();
        await assertCanonicalRoute(page,'/catalog','catalog');
      }
      assert.equal(errors.length,0,'Unexpected page error at '+width+': '+errors.join('; '));
      console.log('PASS mobile navigation '+width,JSON.stringify(state));
      await page.close();
    }
    for(const viewport of [{width:667,height:375},{width:568,height:320}]){
      const page=await browser.newPage({viewport,hasTouch:true,isMobile:true,deviceScaleFactor:1,reducedMotion:'reduce'});
      await page.goto(base,{waitUntil:'domcontentloaded',timeout:45000});
      const trigger=page.locator('#sideMenuBtn');
      await trigger.tap();
      await page.locator('.komi-hub-tools-panel [data-komi-click="collection"]').tap();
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
      await sound.tap();
      assert.equal(await sound.getAttribute('aria-pressed'),'false');
      console.log('PASS landscape menu touch '+viewport.width+'x'+viewport.height);
      await page.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
