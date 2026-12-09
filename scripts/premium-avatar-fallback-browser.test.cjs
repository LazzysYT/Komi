'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {test}=require('node:test');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.resolve(__dirname,'..');
const origin='https://komi-premium-avatar.test';
const avatar='<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#fff"/></svg>';
test('Premium Studio uses static profile avatar if GIF fails, then clears it at sign-out',{skip:!chromium,timeout:18000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{
  const page=await browser.newPage({viewport:{width:390,height:850}});
  const attempts=[],writes=[];
  await page.addInitScript(()=>{
   const id='9c91a432-92ea-47c8-9b80-bd9daada4a27';
   let user={id,user_metadata:{}},onChange;
   const dataFor=table=>({
    komi_profiles:{username:'google_9c91a43292ea47c89b80bd9daada4a27',display_name:'Мой тестовый ник',avatar_url:location.origin+'/good-avatar.svg'},
    komi_premium_badges:{user_id:id},
    komi_premium_media:{avatar_path:id+'/aa91a432-92ea-47c8-9b80-bd9daada4a27.gif'}
   })[table]||null;
   window.supabase={createClient:()=>({
    auth:{onAuthStateChange(fn){onChange=fn;},getSession:async()=>({data:{session:user?{user}:null}}),getUser:async()=>({data:{user}})},
    from(table){return {select(){return this},eq(){return this},maybeSingle:async()=>({data:dataFor(table)})}},
    rpc:async()=>({data:{owned:[],balance:32}}),
    storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:location.origin+'/broken.gif'}})})}
   })};
   window.qaSignOut=()=>{user=null;onChange('SIGNED_OUT');};
  });
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(route.request().method()!=='GET'){writes.push(route.request().method());return route.abort();}
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/broken.gif'){attempts.push('gif');return route.fulfill({status:404});}
   if(url.pathname==='/good-avatar.svg'){attempts.push('static');return route.fulfill({contentType:'image/svg+xml',body:avatar});}
   if(url.pathname==='/komi-shop-catalog.js')return route.fulfill({contentType:'application/javascript',body:`window.KomiShopCatalog={items:[{id:'frame',type:'frame',label:'Рамка',frameClass:'test-frame',cost:3},{id:'shape',type:'shape',label:'Форма',cosmeticClass:'test-shape',cost:4}],isOnSale:()=>true,checkPricing:async()=>true};`});
   const file=path.resolve(root,url.pathname==='/premium'?'premium.html':url.pathname.slice(1));
   return file.startsWith(root+path.sep) && fs.statSync(file,{throwIfNoEntry:false})?.isFile()
       ?route.fulfill({path:file}):route.fulfill({status:404});
  });
  await page.goto(origin+'/premium');
  await page.waitForFunction(()=>document.querySelector('#preview-name').textContent==='Мой тестовый ник');
  for(const selector of ['#preview-avatar','#comment-avatar','.store-icon img','.komi-shop-avatar-shape img']){
   await page.waitForFunction(sel=>{const img=document.querySelector(sel);return img?.src.endsWith('/good-avatar.svg')&&img.naturalWidth>0&&!img.hidden;},selector,{timeout:2200});
  }
  assert.ok(attempts.indexOf('gif')>=0&&attempts.indexOf('static')>attempts.indexOf('gif'),attempts);
  await page.evaluate(()=>window.qaSignOut());
  await page.waitForFunction(()=>document.querySelector('#preview-avatar').hidden&&!document.querySelector('#preview-avatar').hasAttribute('src')
   &&!document.querySelector('#comment-avatar').hasAttribute('src')&&!document.querySelector('.store-icon img'));
  assert.deepEqual(writes,[]);
 }finally{await browser.close();}
});
