'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),path=require('node:path'),fs=require('node:fs/promises');
const {createServer}=require('node:http');
let chromium;try{({chromium}=require('playwright'));}catch{}
const catalog=require('../api/catalog');
const anime=require('../api/anime');
const root=path.resolve(__dirname,'..');
const base={title:'Вечная любовь',originalTitle:'Nan Hong',year:new Date().getFullYear()+1,type:'ona',syncStatus:'synced'};
const stale={...base,id:'60566',episodeCount:32,mainEpisodeCount:32,extraEpisodeCount:0,komiVerifiedDubMask:1};
const known={id:'60567',title:'Доступный сериал',year:2025,type:'tv',syncStatus:'synced',episodeCount:3,komiVerifiedDubMask:1};
const wrong=Array.from({length:32},(_,i)=>({number:i+1,season:1,title:'Эпизод '+(i+1),sources:{'RUS · DubLikTV':
 'https://ru.yummyani.me/iframeCVH.html?dubbing_code=DubLikTV&anime_id=60566&episode='+(i+1)}}));
const detail={...base,episodes:wrong};
const idQuery='[data-komi-anime-id="60566"]';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'};
test('real catalog cards and stale shared episode links never offer the wrong 32 episodes', {skip:!chromium,timeout:45000},async()=>{
 const original=global.fetch;
 global.fetch=async url=>({ok:true,json:async()=>new URL(url).pathname.endsWith('/anime_catalog') ?
     [{shikimori_id:60566,data:detail}] : [stale,known].map(data=>({shikimori_id:data.id,data}))});
 const server=createServer(async(req,res)=>{
  const u=new URL(req.url,'http://localhost');
  req.query=Object.fromEntries(u.searchParams);
  if(u.pathname==='/catalog')return catalog(req,res);
  const title=/^\/anime\/([0-9]+)$/.exec(u.pathname);
  if(title){req.query.id=title[1];return anime(req,res);}
  const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(!file.startsWith(root+path.sep))return res.writeHead(404).end();
  try{res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(await fs.readFile(file));}
  catch{return res.writeHead(404).end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROME||process.env.KOMI_CHROMIUM||undefined});
  const noJs=await browser.newPage({javaScriptEnabled:false});
  await noJs.route('https://**/*',r=>r.abort());
  await noJs.goto(address+'/catalog');
  assert.match(await noJs.locator(idQuery+' small').innerText(),/^2027 · ONA · Анонс$/);
  await noJs.close();
  for(const width of [1280,390]) {
   const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<768,isMobile:width<768,serviceWorkers:'block'});
   page.setDefaultTimeout(6500);
   const attempted=[];
   await page.route('https://**/*',r=>{attempted.push(r.request().url());return r.abort();});
   // Minimal isolated Supabase response for loading the stale title by its
   // existing permalink. It returns the exact bad shape still seen in the DB.
   await page.addInitScript(({stale,known,detail})=>{
    const data=[stale,known].map(data=>({shikimori_id:data.id,data,updated_at:'2026-11-30T01:00:00Z'}));
    const auth={getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
    window.supabase={createClient(){return {auth,
      from(table){
       let after=0;
       const q={select:()=>q,eq:()=>q,gt:(_key,value)=>{after=value;return q;},order:()=>q,limit:()=>q,abortSignal:()=>q,
         single:async()=>({data:{data:detail}}),
         then(resolve){return Promise.resolve({data:table==='komi_catalog_cards'?data.filter(row=>Number(row.shikimori_id)>after):[]}).then(resolve);}};
       return q;
      }
    };}};
   },{stale,known,detail});
   await page.goto(address+'/catalog');
   const card=page.locator('#komiCatalogGrid > '+idQuery);
   await card.waitFor();
   assert.equal(await card.locator('.stream-episodes').innerText(),'Анонс');
   assert.match(await card.locator('small').innerText(),/^2027 · ONA · Анонс$/);
   assert.equal(await card.getByRole('button',{name:/Смотреть/}).count(),0);
   await page.goto(address+'/catalog?category=watchable');
   await page.locator('#komiCatalogGrid > [data-komi-anime-id="60567"]').waitFor();
   assert.equal(await card.count(),0);
   await page.goto(address+'/catalog?audio=ru');
   await page.locator('#komiCatalogGrid > [data-komi-anime-id="60567"]').waitFor();
   assert.equal(await card.count(),0);
   await page.goto(address+'/catalog?category=announced');
   await card.waitFor();
   await card.getByRole('link',{name:/^Вечная любовь/}).click();
   await page.waitForURL('**/anime/60566');
   assert.equal(await page.getByRole('heading',{name:'Вечная любовь'}).count(),1);
   assert.match(await page.locator('article').innerText(),/Анонс\. Серий для просмотра пока нет\./);
   assert.equal(await page.getByRole('link',{name:/Смотреть онлайн|Смотреть в KomiAnime|Открыть плеер|Список серий/}).count(),0);
   assert.equal(await page.locator('a[href$="#player"]').count(),0);
   await page.goto(address+'/anime/60566?season=1&episode=1#player');
   const empty=page.locator('#watchModal.active .komi-player-notice');
   await empty.waitFor();
   assert.match(await empty.innerText(),/Анонс\. Серий для просмотра пока нет\./);
   assert.equal(await page.locator('#watchModal iframe, #watchModal .komi-episode-number').count(),0);
   assert.equal(attempted.some(url=>url.includes('iframeCVH.html')),false);
   await page.close();
  }
 } finally {global.fetch=original;await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
