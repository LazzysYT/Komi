'use strict';
// This test is intentionally confined to localhost, never the hosted project.
// Only public catalog/stream fixtures are intercepted; Auth and list/progress
// requests hit actual local Supabase Auth/PostgREST with owner-only RLS.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {chromium}=require('playwright');
const {createClient}=require('@supabase/supabase-js');
const titleRoute=require('../api/anime');
const root=path.resolve(__dirname,'..');
const api=process.env.KOMI_QA_API,anon=process.env.KOMI_QA_ANON,adminKey=process.env.KOMI_QA_ADMIN;
assert.ok(api&&anon&&adminKey,'Missing disposable local credentials');
assert.ok(['127.0.0.1','localhost'].includes(new URL(api).hostname),'Refusing non-local Supabase');
// Serve the fixture HTML on the local API origin in Chromium. This keeps real
// GoTrue/PostgREST HTTP requests same-origin, avoiding loopback CORS/PNA.
const origin=new URL(api).origin,id='990007';
const name='Komi QA real auth title';
const title={id,shikimoriId:Number(id),title:name,year:2026,type:'Сериал',shikiRating:8,genres:['Фэнтези'],
  poster:'https://shikimori.io/uploads/poster/animes/5114/test.jpeg',desc:'Тестовый тайтл',
  episodeCount:3,komiDetailsLoaded:true,komiDetailsLoadedAt:null,komiCardUpdatedAt:null,
  episodes:[1,2,3].map(number=>({season:1,number,sources:{'RUS · Студия':'https://media.test/player?episode='+number}}))};
const clientOpts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(api,adminKey,clientOpts);
const a=createClient(api,anon,clientOpts),b=createClient(api,anon,clientOpts);
const bundlePath=path.join(root,'node_modules/@supabase/supabase-js/dist/umd/supabase.js');
const bundle=fs.readFileSync(bundlePath,'utf8')+'\n;(()=>{const sdk=window.supabase; window.supabase={...sdk,createClient:(_u,_k,opts)=>sdk.createClient('+JSON.stringify(api)+','+JSON.stringify(anon)+', {...opts,auth:{...opts?.auth,storageKey:"komi-qa-real-session"}})};})();';
function check(result,label){if(result.error)throw Error(label+': '+result.error.message);return result.data;}
async function makeUser(client,username){
 const email=username+'@example.test',password=crypto.randomUUID()+'Aa9!';
 const created=check(await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{username}}),'Create isolated test account');
 const auth=check(await client.auth.signInWithPassword({email,password}),'Real Auth password sign-in');
 assert.equal(auth.user.id,created.user.id);
 return {email,password,uid:auth.user.id};
}
async function titleHTML(){
 const old=global.fetch;
 global.fetch=async()=>Response.json([{shikimori_id:Number(id),data:title}]);
 try{
  let body;const headers={};const res={setHeader(k,v){headers[k]=v},end(v){body=v}};
  await titleRoute({method:'GET',query:{id}},res);
  assert.equal(res.statusCode,200);return body;
 }finally{global.fetch=old;}
}
(async()=>{
 const one=await makeUser(a,'qa_title_owner'),two=await makeUser(b,'qa_title_other');
 assert.notEqual(one.uid,two.uid);
 check(await admin.from('anime_catalog').insert({shikimori_id:Number(id),data:title}),'Seed public metadata');
 check(await a.from('komi_anime_lists').insert({user_id:one.uid,anime_id:Number(id),status:'Смотрю'}),'Seed owned status');
 const progress={user_id:one.uid,anime_id:Number(id),season:1,episode_index:0,position_seconds:45,duration_seconds:100};
 check(await a.from('komi_watch_progress').insert(progress),'Seed unfinished progress');
 const html=await titleHTML(),browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin===origin && /^\/(auth|rest|storage|realtime|functions)\/v1(?:\/|$)/.test(u.pathname))return route.continue();
   if(u.hostname==='cdn.jsdelivr.net'&&u.pathname.includes('supabase-js'))return route.fulfill({contentType:'application/javascript',body:bundle});
   if(u.hostname==='media.test')return route.fulfill({contentType:'text/html',body:'<!doctype html><p>Fixture playback</p>'});
   if(u.origin!==origin)return route.fulfill({json:{}});
   if(u.pathname==='/anime/'+id)return route.fulfill({contentType:'text/html',body:html});
   if(u.pathname==='/api/poster')return route.fulfill({path:path.join(root,'anime-artwork.svg')});
   if(u.pathname.startsWith('/api/'))return route.fulfill({json:{}});
   const filename=path.resolve(root,['/','/profile','/catalog'].includes(u.pathname)?'index.html':u.pathname.slice(1));
   if(!filename.startsWith(root+path.sep)||!fs.existsSync(filename)||!fs.statSync(filename).isFile())return route.fulfill({status:404});
   return route.fulfill({path:filename});
  });
  const catalog=await context.newPage(),profile=await context.newPage(),detail=await context.newPage();
  for(const page of [catalog,profile,detail])page.setDefaultTimeout(15000);
  await catalog.goto(origin+'/catalog',{waitUntil:'domcontentloaded'});
  await catalog.waitForFunction(()=>typeof _supabase!=='undefined'&&!!_supabase);
  console.log('PASS created two isolated accounts and seeded real database');
  catalog.on('requestfailed',req=>{const u=new URL(req.url());if(u.origin===origin && /^\/(auth|rest)\/v1/.test(u.pathname))console.log('Local API request failed:',req.method(),u.pathname,req.failure()?.errorText);});
  const signed=await catalog.evaluate(async ({email,password})=>{
   const result=await _supabase.auth.signInWithPassword({email,password});
   if(result.error)throw Error(result.error.message);
   return result.data.user.id;
  },{email:one.email,password:one.password});
  assert.equal(signed,one.uid,'Browser must perform a real Auth login');
  console.log('PASS browser email/password sign-in');
  async function ready(page,view){
   await page.waitForFunction(uid=>typeof currentUser!=='undefined'&&currentUser?.authUserId===uid&&komiResumeReadyUid===uid,one.uid,{timeout:45000});
   await page.evaluate(async({title,view})=>{
    await initialCatalogPromise.catch(()=>{});
    await komiSessionRestoreQueue.catch(()=>{});
    // Only the public catalog is a deterministic fixture. Private status,
    // session, progress, and cross-tab callbacks are never fabricated.
    animeList=[title]; catalogInitialLoadComplete=true;catalogInitialLoadFailed=false;komiHomeCatalogReady=true;
    currentView=view;
    if(view==='profile'){profilePageSection='anime';profileActiveTab='Просмотрено';profileTargetUser=currentUser.username;}
    render(); window.__qaDocumentToken='original';
   },{title,view});
  }
  await ready(catalog,'catalog');
  await profile.goto(origin+'/profile',{waitUntil:'domcontentloaded'});
  await ready(profile,'profile');
  await detail.goto(origin+'/anime/'+id,{waitUntil:'domcontentloaded'});
  const toggle=detail.locator('#komiTitleStatus .komi-title-status-button');
  await detail.locator('#komiTitleWatchAction').getByText('Продолжить с 1 серии').waitFor();
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute('data-komi-status-kind'),'watching');
  const card=catalog.locator('[data-komi-anime-id="'+id+'"] [data-komi-status-kind="watching"]').first();
  await card.waitFor({state:'attached'});
  const profileCard=profile.locator('[data-komi-profile-card-grid] [data-komi-anime-id="'+id+'"]');
  assert.equal(await profileCard.count(),0);
  await toggle.click();
  await detail.locator('#komiTitleStatusMenu').getByRole('button',{name:'Просмотрено',exact:true}).click();
  await detail.locator('#komiTitleStatusFeedback').getByText(/Статус сохранён/).waitFor();
  assert.equal(await toggle.getAttribute('data-komi-status-kind'),'completed');
  await catalog.locator('[data-komi-anime-id="'+id+'"] [data-komi-status-kind="completed"]').first().waitFor({state:'attached'});
  await profileCard.waitFor({state:'attached'});
  for(const page of [catalog,profile])assert.equal(await page.evaluate(()=>window.__qaDocumentToken),'original','No reload allowed');
  const row=check(await a.from('komi_anime_lists').select('status').eq('anime_id',id).single(),'Read owner status');
  assert.equal(row.status,'Просмотрено');
  for(const table of ['komi_anime_lists','komi_watch_progress']){
   const other=check(await b.from(table).select('anime_id').eq('user_id',one.uid).eq('anime_id',id),'Cross-user RLS');
   assert.equal(other.length,0);
  }
  console.log('PASS real browser email login, actual owner-only RLS, title -> catalog/profile status without reload');
  check(await a.from('komi_watch_progress').update({position_seconds:97}).eq('user_id',one.uid).eq('anime_id',id),'Save finished episode');
  await detail.reload({waitUntil:'domcontentloaded'});
  await detail.locator('#komiTitleWatchAction').getByText('Продолжить с 2 серии').waitFor();
  await detail.locator('#komiTitleWatchAction').click();
  await detail.waitForFunction(()=>typeof currentUser!=='undefined'&&!!currentUser?.authUserId&&typeof openWatchModal==='function',null,{timeout:45000});
  // Cold handoff uses the real owner progress and a public catalog row.
  await detail.waitForFunction(()=>document.querySelector('#watchModal.active .komi-player-heading')?.textContent.includes('Серия 2'),null,{timeout:45000});
  console.log('PASS real Supabase progress: unfinished episode 1, finished episode -> 2, CTA and actual player handoff');
  await context.close();
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
