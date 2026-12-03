'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.resolve(__dirname,'..'),origin='https://komianime.online';

test('registration language reaches the account and direct episode playback, including fallback and manual voice', {skip:!chromium,timeout:60000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{for(const width of [1280,320]){
  const p=await browser.newPage({viewport:{width,height:720},reducedMotion:'reduce'});
  const unexpected=[];p.on('pageerror',e=>unexpected.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.route('**/*',r=>{
   const u=new URL(r.request().url()),f=u.pathname.slice(1);
   if(u.hostname==='media.test')return r.fulfill({contentType:'text/html',body:'<!doctype html><p>Local test media</p>'});
   if(u.pathname==='/api/mikai' && u.searchParams.get('id')==='91001' && u.searchParams.get('watchEpisode')==='2')
    return r.fulfill({json:{url:'https://mikai.me/anime/1-fixture',tracks:[{kind:'sub',team:'Тестова команда',url:'https://ashdi.vip/vod/2'}]}});
   if(u.origin!==origin||u.pathname.startsWith('/api/'))return r.fulfill({contentType:'application/json',body:'{}'});
   if(!f||/^anime\/\d+$/.test(f))return r.fulfill({path:path.join(root,'index.html')});
   const target=path.join(root,f);
   return target.startsWith(root+path.sep)&&fs.existsSync(target)&&fs.statSync(target).isFile()?r.fulfill({path:target}):r.abort();
  });
  await p.goto(origin+'/',{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>typeof openAuthModal==='function'&&typeof window.KomiAuthCaptcha?.run==='function');
  await p.evaluate(()=>{
   window.authAudioCalls=[];
   window.authAudioGet=()=>null;
   const nil={select(){return this},eq(){return this},limit(){return this},order(){return this},maybeSingle:async()=>({data:{} }),then(resolve){return Promise.resolve({data:[]}).then(resolve)}};
   _supabase={auth:{
    async signUp(payload){authAudioCalls.push(payload);return {data:{session:null},error:null}},
    async getSession(){return {data:{session:authAudioGet()},error:null}},
    async updateUser({data}){const session=authAudioGet();session.user.user_metadata={...session.user.user_metadata,...data};return {data:{user:session.user},error:null}}
   },from:()=>nil,rpc:()=>nil};
   openAuthModal('login');
  });
  const language=p.getByRole('combobox',{name:'Язык плееров',exact:true});
  assert.equal(await language.count(),0,'login does not present a registration-only field');
  await p.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
  assert.equal(await language.inputValue(),'');
  await language.focus();
  await p.keyboard.press('End');
  assert.equal(await language.inputValue(),'UKR');
  assert.ok(await language.evaluate(n=>n.getBoundingClientRect().width>160&&n.getBoundingClientRect().right<=innerWidth));
  await p.locator('#regUsername').fill('komi_reader');
  await p.locator('#regEmail').fill('qa-audio@example.test');
  await p.locator('#regPassword').fill('12-symbol-password');
  await p.getByRole('button',{name:'Создать аккаунт',exact:true}).click();
  await p.waitForFunction(()=>authAudioCalls.length===1&&!document.querySelector('#authModal.active'));
  assert.equal(await p.evaluate(()=>authAudioCalls[0].options.data.preferred_audio_language),'UKR');
  await p.evaluate(async()=>{
   const user={id:'12345678-1234-1234-1234-123456789abc',app_metadata:{provider:'email'},
     user_metadata:authAudioCalls[0].options.data};
   window.authAudioGet=()=>({user});
   await restoreGoogleSession();
   const sources=n=>({
    'RUS · Русская студия':'https://media.test/watch?ru='+n,
    ...(n===2?{}:{'UKR · Українська студія':'https://media.test/watch?ua='+n})
   });
   const make=id=>({id,shikimoriId:Number(id),title:'Тестовый тайтл '+id,komiDetailsLoaded:true,episodeCount:4,
    episodes:[1,2,3,4].map(number=>({number,season:1,sources:sources(number)}))});
   animeList=[make('91001'),make('91002')];
   localStorage.setItem('komi_source_91001','RUS · Русская студия');
   window.openAudioFixture=id=>{history.pushState({},'', '/anime/'+id+'?season=1&episode=1#player');applyKomiHashRoute()};
   openAudioFixture('91001');
  });
  const frame=p.locator('#watchModal iframe');
  const next=p.getByRole('button',{name:'Следующая серия',exact:true});
  const assertFrame=token=>p.waitForFunction(t=>document.querySelector('#watchModal iframe')?.src.endsWith(t),token);
  const activeSource=p.locator('#komiCurrentWatchSource');
  const assertActiveLanguage=async language=>{
   assert.match(await activeSource.innerText(),new RegExp('Озвучка .+ · '+language+'$'));
   assert.ok(await activeSource.evaluate(n=>n.getBoundingClientRect().right<=innerWidth+1));
  };
  await assertFrame('ua=1');await assertActiveLanguage('UA');
  await next.click();await assertFrame('/vod/2');
  assert.match(await activeSource.innerText(),/ASHDI · Субтитры Тестова команда · UA/);
  await next.click();await assertFrame('ua=3');await assertActiveLanguage('UA');
  const voice=p.locator('#komiWatchSourceSelect');
  if(width<768){
   await p.getByRole('button',{name:/^Перевод:/}).click();
   await p.getByRole('dialog',{name:'Перевод',exact:true}).getByRole('button',{name:'Русская студия · RUS',exact:true}).click();
  } else await voice.selectOption('RUS · Русская студия');
  await assertFrame('ru=3');
  await next.click();await assertFrame('ru=4');
  await p.evaluate(()=>{closeWatchModal();openAudioFixture('91002');});
  await assertFrame('ua=1');
  await p.evaluate(()=>{closeWatchModal();openAudioFixture('91001');});
  await assertFrame('ru=1');
  await p.evaluate(()=>{closeWatchModal();openProfile();});
  await p.getByRole('button',{name:'Редактировать',exact:true}).click();
  const profileLanguage=p.locator('#komiProfileAudioLanguage');
  assert.equal(await profileLanguage.inputValue(),'UKR');
  await profileLanguage.selectOption('RUS');
  await p.getByRole('button',{name:'Сохранить язык'}).click();
  await p.locator('[data-komi-account-audio-status]').getByText('Язык озвучки сохранён.').waitFor();
  assert.equal(await p.evaluate(()=>authAudioGet().user.user_metadata.preferred_audio_language),'RUS');
  await p.evaluate(()=>openAudioFixture('91002'));
  await assertFrame('ru=1');await assertActiveLanguage('RU');
  assert.deepEqual(unexpected,[]);
  if(process.env.KOMI_AUTH_AUDIO_SHOTS){
   await p.evaluate(()=>{closeWatchModal();openAuthModal('register');});
   await p.locator('#komiRegisterAudio').screenshot({path:path.join(process.env.KOMI_AUTH_AUDIO_SHOTS,'auth-audio-'+width+'.png')});
  }
  await p.close();
 }}finally{await browser.close();}
});
