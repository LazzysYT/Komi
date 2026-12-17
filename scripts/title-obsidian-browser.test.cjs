'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path');
const titleRoute=require('../api/anime');
const root=path.resolve(__dirname,'..'),origin='https://komianime.online',id='990007';
const name='Длинное название аниме для проверки шапки KomiAnime';
const accountFixture=`
window.__titleStatus='Смотрю';
window.__titleProgress={season:1,episode_index:0,position_seconds:97,duration_seconds:100};
window.__titleAuth=null;
window.__titleWrites=[];
window.__titleComments=[];
window.supabase={createClient:()=>({
  auth:{onAuthStateChange(cb){window.__titleAuth=cb;cb('INITIAL_SESSION',{user:{id:'fixture-user'}});}},
  from:(table)=>({
    select(){return this},eq(){return this},is(){return this},in(){return this},gt(){return this},order(){return this},limit(){return this},
    then(resolve,reject){return Promise.resolve({data:table==='komi_comments'?window.__titleComments:[]}).then(resolve,reject);},
    maybeSingle(){return Promise.resolve({data:table==='komi_watch_progress'?window.__titleProgress:{status:window.__titleStatus}})},
    insert(value){
      if(table==='komi_comments')window.__titleComments.push({...value,id:1,author_name:'Участник Komi',created_at:new Date().toISOString()});
      return Promise.resolve({error:null});
    },
    upsert(value){
      window.__titleWrites.push(value);
      return {select(){return this},single:async()=>{
        if(window.__titleFail)return {error:new Error('fixture rejection')};
        window.__titleStatus=value.status;return {data:value};
      }};
    },
    delete(){return {eq(){return this},select:async()=>{
      window.__titleWrites.push(null);window.__titleStatus='';return {data:[{anime_id:${id}}]};
    }};}
  })
})};
`;
async function buildTitleHTML() {
 const previous=global.fetch;
 global.fetch=async()=>Response.json([{shikimori_id:Number(id),data:{title:name,year:2026,type:'TV',shikiRating:9,
   poster:origin+'/anime-artwork.svg',desc:'Тест описания. '.repeat(50),episodeCount:2,episodes:[1,2].map(number=>({season:1,number,sources:{Original:'https://cdn.example/episode-'+number+'.m3u8'}}))}}]);
 try {
  let body;const headers={};const res={setHeader(name,value){headers[name]=value},end(value){body=value}};
  await titleRoute({method:'GET',query:{id}},res);
  assert.equal(res.statusCode,200);
  return body;
 } finally{global.fetch=previous;}
}
test('standalone title keeps original art, neutral franchise and shared list controls at 320/375/390/768/1440', {timeout:100000},async()=>{
 const initial=await buildTitleHTML();
 const browser=await chromium.launch({executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
 try{
  for(const width of [320,375,390,768,1440]){
   const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1,reducedMotion:'reduce'});
   page.setDefaultTimeout(7000);
   let sharedTitleProbes=0;
   await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/anime/101' && route.request().method()==='HEAD')sharedTitleProbes++;
    if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.includes('supabase-js'))return route.fulfill({contentType:'application/javascript',body:accountFixture});
    if(url.hostname==='graphql.anilist.co'){
     const node=(id,format,title,year)=>({id,idMal:id,type:'ANIME',format,seasonYear:year,status:'FINISHED',title:{romaji:title}});
     return route.fulfill({json:{data:{Media:{id:Number(id),relations:{edges:[
      {relationType:'PREQUEL',node:node(81,'TV','Приквел теста',2022)},
      {relationType:'SEQUEL',node:node(101,'TV','Рекомендация 1',2026)},
      {relationType:'SEQUEL',node:node(82,'OVA','OVA теста',2027)},
      {relationType:'SUMMARY',node:node(83,'MOVIE','Фильм теста',2027)},
      {relationType:'OTHER',node:node(84,'TV','Посторонняя часть',2027)}
     ]},recommendations:{nodes:Array.from({length:6},(_,i)=>({mediaRecommendation:node(101+i,'TV','Рекомендация '+(i+1),2026)}))}}}}});
    }
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/anime/'+id)return route.fulfill({contentType:'text/html',body:initial});
    if(url.pathname.startsWith('/anime/'))return route.fulfill({status:200,body:''});
    const file=path.resolve(root,url.pathname.startsWith('/api/poster')?'anime-artwork.svg':url.pathname.replace(/^\//,''));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});
    return route.fulfill({path:file});
   });
   await page.goto(origin+'/anime/'+id,{waitUntil:'load'});
   const toggle=page.locator('#komiTitleStatus .komi-title-status-button');
   const menu=page.locator('#komiTitleStatusMenu');
   await toggle.waitFor();
   assert.equal(await toggle.getAttribute('data-komi-status-kind'),'watching');
   assert.match(await toggle.locator('use').getAttribute('href'),/#check$/);
   assert.deepEqual(await page.locator('.komi-title-backdrop img').evaluate(el=>{const s=getComputedStyle(el);return [s.filter,s.opacity];}),['blur(12px)','0.32']);
   assert.deepEqual(await page.locator('#komiSeoPoster').evaluate(el=>{const s=getComputedStyle(el);return [s.filter,s.borderTopColor];}),['none','rgba(255, 255, 255, 0.08)']);
   assert.match(await page.locator('.komi-title-metadata li').first().evaluate(el=>getComputedStyle(el).fontFamily),/monospace/);
   assert.equal(await page.locator('.komi-title-bento-cell').count(),11);
   assert.equal(await page.locator('#komiSeoPoster').evaluate(el=>getComputedStyle(el).aspectRatio),'2 / 3');
   await page.locator('#komiSeoPoster').waitFor({state:'visible'});
   const synopsis=page.locator('.komi-title-synopsis');
   await synopsis.getByText('Развернуть',{exact:true}).click();
   assert.equal(await synopsis.getAttribute('open'),'');
   await synopsis.getByText('Свернуть',{exact:true}).click();
   assert.equal(await synopsis.getAttribute('open'),null);
   assert.ok(await page.locator('article .komi-journey-title-actions').count());
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.locator('#komiTitleWatchAction').getByText('Продолжить с 2 серии').waitFor();
   assert.equal(await page.locator('#komiTitleWatchAction').getAttribute('href'),'/anime/'+id+'#player');
   assert.deepEqual(await page.locator('.komi-title-bento-cell').first().evaluate(el=>{const s=getComputedStyle(el);return [s.borderBottomColor,s.backgroundColor,s.boxShadow.includes('inset')];}),['rgba(0, 0, 0, 0)','rgb(17, 17, 22)',true]);
   assert.equal(await page.locator('.komi-title-party').getAttribute('href'),'/?watch-party=1&title='+id);
   const current=page.locator('#komiSeoRelations [aria-current=page]');
   await current.waitFor();
   assert.deepEqual(await current.evaluate(el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.color];}),['rgb(17, 17, 22)','rgb(244, 244, 246)']);
   await page.getByRole('link',{name:/Фильм теста/}).waitFor({state:'attached'});
   assert.equal(await page.getByRole('link',{name:/Посторонняя часть/}).count(),0);
   const franchiseMovie=page.getByRole('link',{name:/Фильм теста/});
   assert.match(await franchiseMovie.locator('.komi-title-relation-chip').textContent(),/Фильм/);
   assert.match(await franchiseMovie.locator('.komi-title-relation-meta').textContent(),/2027 · Вышло/);
   await toggle.click();
   assert.equal(await menu.getByRole('button',{name:'Смотрю',exact:true}).getAttribute('aria-pressed'),'true');
   await menu.getByRole('button',{name:'В планах',exact:true}).click();
   await page.locator('#komiTitleStatusFeedback').getByText(/Статус сохранён/).waitFor();
   assert.equal(await toggle.getAttribute('data-komi-status-kind'),'planned');
   assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
   await page.evaluate(()=>{
    window.__titleStatus='Просмотрено';
    window.dispatchEvent(new StorageEvent('storage',{key:'komi_list_changed_v1',newValue:JSON.stringify({animeId:990007})}));
   });
   await page.waitForFunction(()=>document.querySelector('.komi-title-status-button').dataset.komiStatusKind==='completed');
   await page.evaluate(()=>{
    window.__titleStatus='В планах';
    window.dispatchEvent(new StorageEvent('storage',{key:'komi_list_changed_v1',newValue:JSON.stringify({animeId:990007})}));
   });
   await page.waitForFunction(()=>document.querySelector('.komi-title-status-button').dataset.komiStatusKind==='planned');
   await page.evaluate(()=>window.__titleFail=true);
   await toggle.click();
   await menu.getByRole('button',{name:'Просмотрено',exact:true}).click();
   await page.locator('#komiTitleStatusFeedback').getByText(/Не удалось сохранить/).waitFor();
   assert.equal(await toggle.getAttribute('data-komi-status-kind'),'planned');
   await page.evaluate(()=>window.__titleFail=false);
   await toggle.click();
   await menu.getByRole('button',{name:'Убрать из списка',exact:true}).click();
   assert.equal(await toggle.getAttribute('data-komi-status-kind'),null);
   assert.equal(await page.evaluate(()=>window.__titleStatus),'');
   await toggle.click();
   await page.keyboard.press('Escape');
   assert.equal(await toggle.getAttribute('aria-expanded'),'false');
   assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.locator('#komiSeoRecommendations').scrollIntoViewIfNeeded();
   await page.locator('.komi-seo-recommendation').first().waitFor();
   assert.equal(await page.locator('.komi-seo-recommendation').count(),6);
   assert.equal(await page.locator('.komi-seo-recommendation').first().getAttribute('href'),'/anime/101');
   assert.equal(await page.locator('#komiSeoRelations a[href="/anime/101"]').count(),1);
   assert.equal(sharedTitleProbes,1,'Related and recommended links share the same HEAD probe');
   assert.equal(await page.locator('.komi-seo-recommendation small').first().textContent(),'2026 · Сериал · Вышло');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const comments=page.locator('#komiTitleComments');
   await comments.getByRole('textbox').fill('Комментарий со страницы тайтла');
   await comments.getByRole('button',{name:'Отправить'}).click();
   await comments.getByText('Комментарий опубликован.').waitFor();
   assert.deepEqual(await page.evaluate(()=>window.__titleComments.map(({anime_id,episode_number,body})=>[anime_id,episode_number,body])),
    [[Number(id),null,'Комментарий со страницы тайтла']]);
   await page.evaluate(()=>window.__titleAuth('SIGNED_OUT',null));
   await page.locator('#komiTitleListLink').waitFor();
   assert.equal(await toggle.isVisible(),false);
   await page.locator('#komiTitleWatchAction').getByText('▷ Смотреть онлайн').waitFor();
   console.log('PASS title art, compact franchise, focus, status change/removal and no overflow at '+width+'px');
   await page.close();
  }
 }finally{await browser.close();}
});
