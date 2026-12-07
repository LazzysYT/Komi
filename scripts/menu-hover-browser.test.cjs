'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),origin='https://menu-hover.test';

test('menu links and buttons share hover and press feedback without changing selection or touch behavior',{timeout:60000},async()=>{
  const browser=await chromium.launch({executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
  try {
    for(const [width,touch,reducedMotion] of [[1440,false,'no-preference'],[1440,false,'reduce'],[390,false,'no-preference'],[390,true,'no-preference']]){
      const page=await browser.newPage({viewport:{width,height:880},hasTouch:touch,reducedMotion});
      page.setDefaultTimeout(7000);
      await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin)return route.abort();
        if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
        const file=path.resolve(root,url.pathname==='/'?'index.html':url.pathname.slice(1));
        if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});
        return route.fulfill({path:file});
      });
      await page.goto(origin,{waitUntil:'load'});
      await page.waitForFunction(()=>document.querySelector('link[data-komi-deferred-style="motion"]')?.media==='all');
      const scale=el=>el.evaluate(node=>parseFloat(getComputedStyle(node).scale)||1);
      const verifyHover=async(el)=>{
        const label=await el.evaluate(node=>node.getAttribute('aria-label')||node.textContent.trim());
        const supportsMotion=!touch&&reducedMotion==='no-preference';
        const transition=await el.evaluate(node=>getComputedStyle(node).transitionProperty.split(',').map(v=>v.trim()));
        assert.equal(transition.includes('scale'),reducedMotion!=='reduce',label+' scale transition');
        await el.hover();
        if(supportsMotion)await el.evaluate(node=>Promise.allSettled(node.getAnimations().map(animation=>animation.finished)));
        assert.equal((await scale(el))>1,supportsMotion,label+' hover at '+width+'px');
        await page.mouse.move(0,200);
      };
      const nav=page.locator(width<768?'#komiMasthead .komi-bottom-nav':'#komiMasthead .komi-journey-nav');
      const current=nav.locator('[aria-current="page"]');
      const activeStyle=el=>el.evaluate(node=>[getComputedStyle(node).color,getComputedStyle(node).backgroundColor,getComputedStyle(node).boxShadow]);
      const selected=await activeStyle(current);
      for(const el of await nav.locator(':scope > :is(a,button)').all())await verifyHover(el);
      await current.hover();
      assert.equal(await current.getAttribute('aria-current'),'page');
      assert.deepEqual(await activeStyle(current),selected);
      await page.mouse.move(0,200);

      for(const el of await page.locator('#komiMasthead :is(#komiLayoutMenu,#komiSearchTrigger,#komiJourneyAccount,#komiTopFriends):visible').all())await verifyHover(el);
      const catalog=nav.getByRole('link',{name:'Каталог'});
      if(reducedMotion!=='reduce'){
        await catalog.hover();
        await page.mouse.down();
        await catalog.evaluate(node=>Promise.allSettled(node.getAnimations().map(animation=>animation.finished)));
        assert.ok(await scale(catalog)<1,'link retains tactile press');
        await page.mouse.move(0,200);
        await page.mouse.up();
      }
      const menu=page.locator('#komiLayoutMenu');
      if(await menu.isVisible()){
        if(touch)await menu.tap();else await menu.click();
        const drawer=page.locator('#komiLayoutNavigation[open]');
        await drawer.waitFor();
        for(const el of await drawer.locator('nav > :is(a,button)').all())await verifyHover(el);
        const party=drawer.getByRole('button',{name:'Watch Party'});
        await party.evaluate(node=>node.setAttribute('aria-disabled','true'));
        await party.hover();
        assert.equal(await scale(party),1,'disabled button must not animate');
        await page.keyboard.press('Escape');
        await drawer.waitFor({state:'hidden'});
        assert.ok(await menu.evaluate(node=>node===document.activeElement),'focus returns to the trigger');
      }
      await page.close();
    }
  }finally{await browser.close();}
});
