'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path');
const titleRoute=require('../api/anime');
const root=path.resolve(__dirname,'..'),origin='https://komianime.online',id='52991';
const card={id,title:'Тестовый тайтл',year:2026,type:'TV',episodeCount:2,
 episodes:[1,2].map(number=>({season:1,number,sources:{Original:'https://cdn.example/episode-'+number+'.m3u8'}}))};
const row={shikimori_id:Number(id),data:card};
async function titleHTML(){
 const prev=global.fetch;global.fetch=async()=>Response.json([row]);
 try {
  let body;const res={setHeader(){},end(value){body=value}};
  await titleRoute({method:'GET',query:{id}},res);assert.equal(res.statusCode,200);return body;
 } finally {global.fetch=prev;}
}
const sdk=`
const user={id:'a893ac21-f5f0-4824-ae7c-cde8de259bbc',app_metadata:{provider:'email'},user_metadata:{username:'party_tester'}};
const getSession=()=>sessionStorage.getItem('fixture-auth')==='yes'?{user}:null;
const listeners=[];
const api={auth:{
 getSession:async()=>({data:{session:getSession()}}),
 onAuthStateChange:cb=>{listeners.push(cb);queueMicrotask(()=>cb('INITIAL_SESSION',getSession()));return {data:{subscription:{unsubscribe(){}}}}},
 signInWithOAuth:async()=>{sessionStorage.setItem('fixture-auth','yes');location.assign('/');return {error:null}},
 signInWithPassword:async()=>{sessionStorage.setItem('fixture-auth','yes');for(const cb of listeners)cb('SIGNED_IN',getSession());return {data:{session:getSession()},error:null}}
},from(table){
 const result={data:['anime_catalog','komi_catalog_cards'].includes(table)?[${JSON.stringify(row)}]:[],error:null};
 const one=()=>({data:table==='komi_profiles'?{display_name:'QA'}:result.data[0]??null,error:null});
 let q; q=new Proxy({then:(ok,no)=>Promise.resolve(result).then(ok,no),maybeSingle:async()=>one(),single:async()=>one()},{get(t,k){return k in t?t[k]:()=>q}});
 return q
},rpc:async(name,args)=>{window.fixtureRpc.push([name,args]);return {data:[],error:null}}};
window.fixtureRpc=[];
window.supabase={createClient:()=>api};
`;
test('title Watch Party route resumes the same lobby after signing in without creating a room',{timeout:45000},async()=>{
 const html=await titleHTML();
 const browser=await chromium.launch({executablePath:process.env.KOMI_CHROMIUM||undefined});
 try {
  for(const mode of ['guest','signed-in','oauth','cancelled','invite']){
   const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
   page.setDefaultTimeout(6000);
   if(mode==='signed-in'||mode==='invite')await page.addInitScript(()=>sessionStorage.setItem('fixture-auth','yes'));
   await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase-js'))return route.fulfill({contentType:'application/javascript',body:sdk});
    if(u.origin!==origin)return route.abort();
    if(u.pathname==='/anime/'+id)return route.fulfill({contentType:'text/html',body:mode==='invite'?html.replace('watch-party=1&amp;title='+id,'watch-party=1&amp;title='+id+'&amp;party=5a3bfd2a-33e5-44ad-a9ad-cb44466855ef'):html});
    if(u.pathname==='/')return route.fulfill({path:path.join(root,'index.html')});
    if(u.pathname.startsWith('/api/'))return route.fulfill({status:404});
    const file=path.resolve(root,'.'+u.pathname);
    return file.startsWith(root+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile()?route.fulfill({path:file}):route.fulfill({status:404});
   });
   await page.goto(origin+'/anime/'+id,{waitUntil:'domcontentloaded'});
   await page.locator('.komi-title-party').click();
   await page.waitForURL(origin+'/');
   if(mode==='invite'){
    await page.waitForFunction(()=>fixtureRpc.some(([,args])=>Object.values(args??{}).includes('5a3bfd2a-33e5-44ad-a9ad-cb44466855ef')));
    assert.equal(await page.locator('#partyCreateForm').count(),0);
   }else if(mode==='oauth'){
    await page.locator('#authModal.active').getByRole('button',{name:'Продолжить через Google'}).click();
   }else if(mode!=='signed-in'){
    const modal=page.locator('#authModal.active');
    await modal.waitFor();
    assert.equal(await page.locator('#partyCreateForm').count(),0);
    if(mode==='cancelled')await page.evaluate(()=>{closeAuthModal();openAuthModal('login');});
    await page.evaluate(()=>{window.KomiAuthCaptcha={cancel(){},run:async(_form,cb)=>({value:await cb()})};});
    await modal.locator('#loginUsername').fill('party@example.test');
    await modal.locator('#loginPassword').fill('fixture-password');
    await modal.getByRole('button',{name:'Войти',exact:true}).click();
    await page.waitForFunction(()=>currentUser?.username==='party_tester'&&!document.querySelector('#authModal.active'));
   }
   if(mode==='cancelled')assert.equal(await page.locator('#partyCreateForm').count(),0);
   else if(mode!=='invite'){
    await page.waitForFunction(want=>document.querySelector('#partyAnimePick')?.value===want,id);
    await page.locator('#watchPartyModalContent').getByRole('button',{name:'Закрыть',exact:true}).click();
    await page.evaluate(()=>queueKomiSessionRestore());
    assert.equal(await page.locator('#partyCreateForm:visible').count(),0,'repeat session restore cannot reopen the lobby');
   }
   assert.equal(await page.evaluate(()=>fixtureRpc.some(([,args])=>JSON.stringify(args)?.includes('"create"'))),false);
   await page.close();
  }
 } finally {await browser.close();}
});
