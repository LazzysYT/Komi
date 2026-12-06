'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.resolve(__dirname,'..'),origin='https://komi-wallet.test';

test('masthead shows AniCoin only after verified auth and its own numeric wallet response', {skip:!chromium,timeout:45000},async()=>{
 const browser=await chromium.launch({executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
 try{
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:844},hasTouch:width<768,reducedMotion:'reduce',serviceWorkers:'block'});
   page.setDefaultTimeout(8000);
   await page.addInitScript(()=>{
    let sessionUid=null,provideSession;
    const authChanges=new Set();
    const firstSession=new Promise(resolve=>{provideSession=resolve;});
    const makeSession=id=>id?{user:{id,app_metadata:{provider:'email'},user_metadata:{username:id}}}:null;
    const reply=result=>({data:result,error:null});
    const chain=result=>new Proxy(Promise.resolve(reply(result)),{get(target,key){
     if(key==='then')return target.then.bind(target);
     if(key==='maybeSingle')return async()=>reply(null);
     return ()=>chain(result);
    }});
    const requests=[];
    window.walletTest={
     requests,
     ready(id){sessionUid=id;provideSession();},
     switchTo(id){sessionUid=id;for(const change of authChanges)change(id?'SIGNED_IN':'SIGNED_OUT',makeSession(id));}
    };
    window.supabase={createClient:()=>({
     auth:{
      onAuthStateChange(callback){authChanges.add(callback);return {data:{subscription:{unsubscribe(){authChanges.delete(callback);}}}};},
      async getSession(){await firstSession;return reply({session:makeSession(sessionUid)});}
     },
     from:()=>chain([]),
     rpc(name){
      if(name!=='komi_anicoin')return chain([]);
      return new Promise(resolve=>requests.push({uid:sessionUid,respond:balance=>resolve(reply({balance}))}));
     }
    })};
   });
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
    const rel=url.pathname==='/'?'index.html':url.pathname.slice(1);
    const file=path.resolve(root,rel);
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});
    return route.fulfill({path:file});
   });
   await page.goto(origin,{waitUntil:'load'});
   const wallet=page.locator('#komiHeaderAniCoin'),value=wallet.locator('#komiHeaderAniCoinValue');
   const hidden=async()=>{
    assert.equal(await wallet.isVisible(),false);
    assert.equal(await value.textContent(),'');
    assert.equal(await page.getByRole('link',{name:/Баланс AniCoin/}).count(),0);
   };
   await hidden(); // unresolved auth
   await page.evaluate(()=>walletTest.ready(null));
   await page.waitForFunction(()=>komiSessionResolved);
   await hidden(); // resolved guest

   const open=async id=>{
    await page.evaluate(id=>walletTest.switchTo(id),id);
    await page.waitForFunction(id=>currentUser?.authUserId===id&&walletTest.requests.some(r=>r.uid===id),id);
   };
   const respond=async (id,balance)=>page.evaluate(([id,balance])=>{
    const req=walletTest.requests.find(r=>r.uid===id&&!r.done);req.done=true;req.respond(balance);
   },[id,balance]);
   await open('first');
   await hidden(); // authenticated, first wallet request pending
   await respond('first',' ');
   await hidden(); // malformed value must not appear as zero
   await page.evaluate(()=>{window.pendingWallet=aniCoinRequest('read');});
   await respond('first',0);
   await page.evaluate(()=>pendingWallet);
   assert.equal(await wallet.isVisible(),true);
   assert.equal(await page.getByRole('link',{name:'Баланс AniCoin: 0',exact:true}).count(),1);

   await page.evaluate(()=>{window.oldWallet=aniCoinRequest('read');});
   await open('second');
   await hidden(); // no stale previous account number while second wallet loads
   await respond('first',999);
   await page.evaluate(()=>oldWallet);
   await hidden();
   await respond('second',1047);
   await wallet.waitFor();
   assert.equal(await value.textContent(),new Intl.NumberFormat('ru-RU').format(1047));

   // Desktop must show the complete formatted number, not just retain it in
   // textContent or the accessible label. At phone widths keep the compact
   // header inside the viewport without overlapping other controls.
   for(const [viewportWidth,balance] of (width<768
    ? [[320,10355],[375,103355],[390,103355]]
    : [[768,103355],[991,103355],[1024,10355],[1151,103355],[1440,10355],[1440,103355],[1920,103355]])){
    await page.setViewportSize({width:viewportWidth,height:844});
    await page.evaluate(()=>{window.pendingWallet=aniCoinRequest('read');});
    await respond('second',balance);
    await page.evaluate(()=>pendingWallet);
    assert.equal(await value.textContent(),new Intl.NumberFormat('ru-RU').format(balance));
    const state=await wallet.evaluate(coin=>{
     const label=coin.querySelector('#komiHeaderAniCoinValue'),range=document.createRange();
     range.selectNodeContents(label);
     const box=coin.getBoundingClientRect(),text=range.getBoundingClientRect();
     const conflicts=[...document.querySelectorAll('#komiMasthead :is(.komi-journey-brand,.komi-journey-nav,.komi-top-account > :is(a,button))')]
      .filter(el=>el!==coin&&el.getClientRects().length)
      .filter(el=>{
       const other=el.getBoundingClientRect();
       return Math.min(box.right,other.right)-Math.max(box.left,other.left)>1&&
        Math.min(box.bottom,other.bottom)-Math.max(box.top,other.top)>1;
      }).map(el=>el.id||el.className);
     return {left:box.left,right:box.right,textLeft:text.left,textRight:text.right,overflows:label.scrollWidth>label.clientWidth+1,conflicts};
    });
    assert.ok(state.left>=0&&state.right<=viewportWidth,`chip outside viewport at ${viewportWidth}px: ${JSON.stringify(state)}`);
    assert.deepEqual(state.conflicts,[],`chip overlaps masthead at ${viewportWidth}px: ${JSON.stringify(state)}`);
    if(viewportWidth>=768)
     assert.ok(!state.overflows&&state.textLeft>=state.left&&state.textRight<=state.right,
      `clipped balance at ${viewportWidth}px: ${JSON.stringify(state)}`);
   }

   await page.evaluate(()=>walletTest.switchTo(null));
   await page.waitForFunction(()=>currentUser===null);
   await hidden(); // signed out
   await page.close();
  }
 }finally{await browser.close();}
});
