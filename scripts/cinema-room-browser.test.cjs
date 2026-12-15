'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.resolve(__dirname,'..'),origin='https://komianime.online';
const tinyVideo=Buffer.from(fs.readFileSync(path.join(__dirname,'player-ux-browser.cjs'),'utf8')
 .match(/body:Buffer\.from\('([A-Za-z0-9+/=]+)','base64'\)/)[1],'base64');
const wide='assets/hero/daily/61967-pn7ZN5POA455AqIVejsL4YiKxiSv2.webp';
const layout=node=>{const r=node.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,w:r.width,h:r.height};};
test('cinema room stacks title, video and playback strip; extras and iframe recovery stay reachable',{skip:!chromium,timeout:45000},async()=>{
 const b=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{for(const width of [1920,1440,1366,390,320]){
  const height=width===1366?768:900;
  const p=await b.newPage({viewport:{width,height},hasTouch:width===390,reducedMotion:'reduce'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
  const modules=['cinema-layout-v3.js','cinema-hud-v4.js','cinema-clean-v5.js','cinema-watch-monochrome.js','komi-watch-compact-v6.js'];
  const watchRequests=[];
  p.on('request',request=>{
   const file=new URL(request.url()).pathname.slice(1);
   if(modules.includes(file))watchRequests.push(file);
  });
  const dailyShell=width===390 ? require('../api/home').renderDailyHome(fs.readFileSync(path.join(root,'index.html'),'utf8')) : '';
  const art=fs.readFileSync(path.join(root,wide));
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url()),f=u.pathname.slice(1);
   if(u.hostname==='media.test'&&u.pathname==='/approved.webm')return r.fulfill({contentType:'video/webm',headers:{'access-control-allow-origin':'*'},body:tinyVideo});
   if(u.hostname==='media.test'&&u.pathname.startsWith('/preview/'))return r.fulfill({contentType:'image/webp',body:art});
   if(u.hostname==='media.test'&&u.pathname==='/player'){
    return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:0;background:#09090b center/cover no-repeat url(/preview/1.webp);height:100vh;display:grid;place-items:center}button{font:24px sans-serif;width:60px;height:60px;border:1px solid #fff8;border-radius:50%;color:white;background:#101016aa;display:grid;place-items:center}button::before{content:"";;border:8px solid transparent;border-left:13px solid white;margin-left:10px}</style><button aria-label="Начать просмотр"></button>'});
   }
   if(u.origin!==origin||u.pathname.startsWith('/api/'))return r.fulfill({contentType:'application/json',body:'{}'});
   if(!f && dailyShell)return r.fulfill({contentType:'text/html',body:dailyShell});
   if(!f||/^anime\/\d+$/.test(f))return r.fulfill({contentType:'text/html',path:path.join(root,'index.html')});
   if(!/^[a-z0-9_./-]+$/i.test(f))return r.abort();
   const target=path.join(root,f);
   return fs.existsSync(target)&&fs.statSync(target).isFile()?r.fulfill({path:target}):r.abort();
  });
  await p.goto(origin+'/',{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>typeof window.KomiMobileSheets?.openSource==='function'&&typeof window.openWatchModal==='function');
  if(dailyShell)assert.deepEqual(watchRequests,[],'daily home must not request watch adapters before playback');
  if(dailyShell){
   for(const group of ['watch','shop','living','cosmetics','editions','comment-design']){
    const sheet=p.locator('link[data-komi-deferred-style="'+group+'"]');
    assert.equal(await sheet.getAttribute('href'),null);
    assert.ok(await sheet.getAttribute('data-komi-route-style-href'));
   }
  }
  await p.evaluate(async()=>{
   const base={id:'5114',shikimoriId:5114,title:'Стальной алхимик: Братство',type:'ТВ Сериал',year:2009,shikiRating:9.11,poster:'https://media.test/preview/poster.webp',komiDetailsLoaded:true,episodeCount:64};
   base.episodes=Array.from({length:68},(_,i)=>({season:1,number:i+1,
    duration:i<64?1440:null,preview:i<6&&i!==3?'https://media.test/preview/'+(i+1)+'.webp':'',
    sources:i<64?{'Озвучка AniLibria':'https://media.test/player?ep='+(i+1),'Субтитры':'https://media.test/player?sub='+(i+1)}:{'Озвучка STEPonee':'https://media.test/player?extra='+(i+1)}
   }));
   const demo={...base,id:'61967',shikimoriId:61967,title:'Чёрный клевер 2',year:2026,shikiRating:8.9,episodeCount:12,episodes:base.episodes.slice(0,12)};
   animeList=[base,demo];
   localStorage.setItem('komi_adfree_only_v1','false');
   localStorage.setItem('komi_source_5114','Озвучка AniLibria');
   await openWatchModal('5114',1,0,'Озвучка AniLibria');
  });
  if(dailyShell)assert.deepEqual(watchRequests.slice().sort(),modules.slice().sort());
  const dock=p.locator('.komi-cinema-v7 .komi-player-support'),heading=p.locator('.komi-cinema-v7 > .komi-player-heading'),frame=p.locator('.komi-cinema-v7 iframe');
  const next=p.locator('#komiNextEpisode');
  await next.waitFor();
  await p.waitForFunction(()=>document.querySelector('link[data-komi-deferred-style="watch"]')?.sheet);
  if(dailyShell){
   await p.waitForFunction(()=>document.querySelector('link[data-komi-deferred-style="comment-design"]')?.sheet);
   for(const group of ['shop','living','cosmetics','editions']){
    assert.equal(await p.locator('link[data-komi-deferred-style="'+group+'"]').getAttribute('href'),null);
   }
  }
  const allow=p.locator('#komiAllowUnverifiedSource');
  await frame.waitFor();
  assert.equal(await allow.count(),0,'ordinary iframe opens immediately when no verified option exists');
  assert.equal(await p.locator('video#animeVideoPlayer').count(),0);
  const externalShell=p.locator('.player-wrapper.komi-external-playback-frame');
  assert.equal(await externalShell.locator('iframe').count(),1);
  assert.equal(await externalShell.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(9, 9, 13)');
  assert.equal(await frame.getAttribute('aria-describedby'),'komiExternalPlaybackNotice');
  const externalNotice=p.locator('#komiExternalPlaybackNotice');
  assert.equal(await externalNotice.getByText('Возможна реклама',{exact:true}).isVisible(),true);
  assert.equal(await externalNotice.locator('strong').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(17, 17, 22)');
  await p.frameLocator('.komi-external-playback-frame iframe').getByRole('button',{name:'Начать просмотр'}).waitFor();
  const [head,player,strip]=await Promise.all([heading.evaluate(layout),frame.evaluate(layout),dock.evaluate(layout)]);
  const layoutInOrder=head.bottom<=player.top+1&&player.bottom<=strip.top+1;
  assert.ok(layoutInOrder,JSON.stringify({width,head,player,strip}));
  assert.ok(Math.abs(player.w/player.h-16/9)<.06);
  const stageGeometry = await p.locator('.komi-cinema-v7').evaluate(stage=>({
    rows:getComputedStyle(stage).gridTemplateRows,
    children:[...stage.querySelectorAll(':scope > *, :scope > .komi-watch-main > *')].map(el=>{
      const css=getComputedStyle(el),box=el.getBoundingClientRect();
      return [el.className,css.display,css.gridRow,css.gridColumn,Math.round(box.height)];
    })
  }));
  assert.ok(strip.bottom<=height-2,JSON.stringify({width,height,head,player,strip,stageGeometry}));
  const nextButton=await next.evaluate(layout);
  const nextText=next.locator('.komi-cinema-next-text');
  if(await nextText.isVisible()){
   const box=await nextText.evaluate(layout);
   assert.ok(nextButton.left<box.left&&nextButton.right>=box.right+2,'Next label must fit within the button');
  }else{
   assert.equal(await next.getAttribute('aria-label'),'Следующая серия','Icon keeps an accessible name');
   assert.equal(await next.locator('svg').isVisible(),true);
  }
  assert.ok(nextButton.bottom<=height-2);
  assert.equal(await dock.locator('#komiNextEpisode').count(),1);
  if(width===1920){
   await next.focus();
   await p.setViewportSize({width:390,height});
   const moved=dock.locator('#komiNextEpisode');
   await moved.waitFor();
   assert.equal(await moved.evaluate(x=>x===document.activeElement),true);
   await p.setViewportSize({width,height});
   await moved.waitFor();
  }
  assert.equal(await p.locator('.komi-cinema-v7 .player-wrapper').getByRole('group',{name:'Управление видео'}).count(),0);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await p.locator('.komi-watch-quick-actions .komi-deck-more > summary').click();
  const help=p.locator('.komi-watch-quick-actions .komi-deck-menu').getByRole('button',{name:'Видео не работает?',exact:true});
  await help.click();
  const recovery=p.locator('#komiPlayerRecovery');await recovery.getByRole('button',{name:'Сменить озвучку',exact:true}).waitFor();
  assert.equal(await recovery.getByRole('button',{name:'Повторить',exact:true}).evaluate(x=>x===document.activeElement),true);
  if(width===390){
   await recovery.getByText('Сообщить о проблеме',{exact:true}).click();
   const report=recovery.getByRole('textbox',{name:'Дополните сообщение перед отправкой'});
   const draft=await report.inputValue();
   assert.match(draft,/Стальной алхимик/);
   assert.match(draft,/Сезон 1, серия 1/);
   assert.match(draft,/Источник — Озвучка AniLibria/);
   assert.match(draft,/https:\/\/komianime\.online\/anime\/5114\?season=1&episode=1#player/);
   assert.doesNotMatch(draft,/media\.test/);
   const edited=draft+'\nВидео не запускается.';
   await report.fill(edited);
   await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
    writeText:async text=>{window.testPlayerReport=text;}
   }}));
   const copy=recovery.getByRole('button',{name:'Скопировать сообщение'});
   await copy.click();
   await recovery.getByText('Сообщение скопировано. Вставьте его в Telegram.').waitFor();
   assert.equal(await p.evaluate(()=>window.testPlayerReport),edited);
   assert.match(await recovery.getByRole('link',{name:'Открыть Telegram'}).getAttribute('href'),/^https:\/\/t\.me\//);
   await p.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw new Error('Clipboard denied');};});
   await copy.click();
   await recovery.getByText('Скопируйте выделенный текст вручную.').waitFor();
   assert.equal(await report.evaluate(input=>input.selectionStart===0&&input.selectionEnd===input.value.length),true);
  }
  await p.locator('.komi-watch-quick-actions .komi-deck-more > summary').click();
  await help.click();
  assert.equal(await recovery.isVisible(),false);
  assert.equal(await p.locator('.komi-watch-quick-actions .komi-deck-more > summary')
    .evaluate(el=>!el.parentElement.open&&el===document.activeElement),true);
  const sidebar=p.locator('.komi-watch-sidebar');
  if(width<=767)await sidebar.getByRole('button',{name:'Серии',exact:true}).click();
  assert.equal(await sidebar.getByRole('heading',{level:3}).locator('span').textContent(),'64');
  assert.equal(await sidebar.locator('.komi-cinema-extra-count').textContent(),'+4');
  assert.equal(await sidebar.locator('.komi-cinema-extra-divider').count(),1);
  assert.equal(await sidebar.locator('.komi-episode-number[data-supplemental-label]:not([data-supplemental-label=""])').count(),4);
  const search=sidebar.getByRole('searchbox');await search.fill('1');assert.equal(await sidebar.locator('.komi-cinema-extra-divider').isVisible(),false);
  await search.fill('65');assert.equal(await sidebar.locator('.komi-cinema-extra-divider').isVisible(),true);
  if(width<=767) await p.keyboard.press('Escape');
  await dock.getByRole('button',{name:'Субтитры · 64 сер.'}).click();
  await dock.getByRole('combobox',{name:'Выбрать перевод для текущей серии'}).selectOption('Субтитры');
  assert.match(await frame.getAttribute('src'),/sub=1/);
  assert.ok(Math.abs((await frame.evaluate(layout)).h-player.h)<=1);
  await next.click();
  assert.equal(await allow.count(),0,'automatic fallback is reevaluated for the next episode');
  assert.match(await frame.getAttribute('src'),/sub=2/);
  await p.evaluate(async()=>{
    const anime=animeList.find(x=>x.id==='5114');
    anime.episodes[0].sources['Без рекламы · Тест']='https://media.test/approved.webm';
    closeWatchModal();
    await openWatchModal('5114',1,0,'Озвучка AniLibria');
  });
  assert.equal(await frame.count(),0,'an approved stream outranks the old external preference');
  assert.equal(await externalShell.count(),0);
  assert.equal(await externalNotice.count(),0);
  assert.equal(await p.locator('#komiWatchSourceSelect').inputValue(),'Без рекламы · Тест');
  const native=p.locator('#animeVideoPlayer');
  await p.waitForFunction(()=>document.querySelector('#animeVideoPlayer')?.readyState>=1);
  assert.equal(await p.locator('.komi-v4-picker').isVisible(),false);
  assert.equal(await p.locator('#komiWatchPlayerSelect').isVisible(),true);
  assert.equal(await dock.getByRole('combobox',{name:'Выбрать перевод для текущей серии'}).isVisible(),true);
  assert.equal(await native.count(),1);
  if(width>1050){
    const playback=await dock.evaluate(layout);
    const actions=await p.locator('.komi-cinema-v7 > .komi-watch-quick-actions').evaluate(layout);
    const gap=actions.top-playback.bottom;
    assert.ok(gap>=-2&&gap<=48,JSON.stringify({width,playback,actions,gap}));
  }
  const shelf=p.locator('.komi-cinema-v7 > .komi-watch-quick-actions');
  const list=shelf.locator('.komi-status-picker > summary');
  const favorite=shelf.getByRole('button',{name:'В избранное',exact:true});
  const party=shelf.getByRole('button',{name:'Смотреть вместе',exact:true});
  const overflow=shelf.locator('.komi-deck-more > summary');
  const share=shelf.locator('.komi-cinema-share');
  const comments=p.locator('#komiAnimeComments');
  const thread=comments.getByRole('button',{name:'Серия 1',exact:true});
  const general=comments.getByRole('button',{name:'Об аниме',exact:true});
  const input=comments.getByRole('textbox',{name:'Текст комментария'});
  const bounds=await shelf.evaluate(layout);
  const cinema=shelf.getByRole('button',{name:'Режим кинотеатра',exact:true});
  const primaryControls = [list,favorite,party,cinema,share,overflow];
  for(const button of primaryControls){
   assert.equal(await button.evaluate(x=>getComputedStyle(x).borderTopLeftRadius),'999px');
   const box=await button.evaluate(layout);
   assert.ok(box.h>=44&&box.w>=44&&box.left>=bounds.left-1&&box.right<=bounds.right+1,JSON.stringify({width,bounds,box}));
  }
  assert.ok((await party.evaluate(layout)).right<=(await cinema.evaluate(layout)).left+1,'Party belongs to the left action group');
  assert.equal(await shelf.locator('.komi-episodes-toggle').count(),0);
  assert.equal(await cinema.count(),1);
  await list.click();
  assert.equal(await shelf.locator('.komi-status-picker').getAttribute('open'),'');
  await p.keyboard.press('Escape');
  assert.equal(await shelf.locator('.komi-status-picker').getAttribute('open'),null);
  await overflow.click();
  assert.equal(await shelf.locator('.komi-deck-more').getAttribute('open'),'');
  assert.equal(await shelf.locator('.komi-deck-menu .komi-cinema-share,.komi-deck-menu .komi-cinema-party').count(),0);
  assert.equal(await share.isVisible(),true);
  assert.equal(await party.isVisible(),true);
  await p.keyboard.press('Escape');
  assert.equal(await shelf.locator('.komi-deck-more').getAttribute('open'),null);
  const login=comments.getByRole('button',{name:'Войти, чтобы написать комментарий'});
  assert.equal(await login.isVisible(),true);
  assert.equal(await input.isVisible(),false);
  await p.evaluate(()=>{
   currentUser={authUserId:'cinema-fixture',username:'cinema_fixture'};
   window.KomiComments.refreshAuth();
  });
  const activateThread = button => width===390 ? button.tap() : button.click();
  await p.waitForFunction(()=>document.querySelector('.komi-comments-input')?.offsetHeight===44);
  await input.focus();
  await p.waitForFunction(()=>document.querySelector('.komi-comments-input')?.offsetHeight===96);
  await activateThread(general);
  assert.equal(await general.getAttribute('aria-pressed'),'true','first activation works with the composer focused but empty');
  assert.equal(await general.evaluate(button=>button===document.activeElement),true);
  await thread.press('Enter');
  assert.equal(await thread.getAttribute('aria-pressed'),'true','keyboard can switch back to the episode');
  await input.fill('Черновик к серии');
  await activateThread(general);
  assert.equal(await general.getAttribute('aria-pressed'),'true','first activation works with a focused draft');
  assert.equal(await input.inputValue(),'');
  await activateThread(thread);
  assert.equal(await input.inputValue(),'Черновик к серии');
  assert.equal(await thread.evaluate(x=>getComputedStyle(x).borderTopLeftRadius),'999px');
  assert.equal(await input.evaluate(x=>getComputedStyle(x).borderTopLeftRadius),'12px');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await p.evaluate(()=>{
   currentUser=null;
   window.KomiComments.refreshAuth();
  });

  if ([1920,390].includes(width)) {
   const voice = p.locator('#komiWatchSourceSelect');
   const playerChoice = p.locator('#komiWatchPlayerSelect');
   const cvhVoice = 'Озвучка AniLibria (Плеер CVH)';
   await p.evaluate(async () => {
    const demo = animeList.find(x=>x.id==='61967');
    demo.episodes = [1,2,3].map(number=>({season:1,number,sources:{
     'Озвучка AniLibria':'https://media.test/player?ep='+number,
     ...(number === 2 ? {} : {'Озвучка AniLibria (Плеер CVH)':'https://media.test/player?cvh='+number}),
     'Субтитры (Плеер CVH)':'https://media.test/player?cvhsub='+number,
    }}));
    closeWatchModal();
    localStorage.setItem('komi_source_61967', 'Озвучка AniLibria');
    await openWatchModal('61967',1,0,'Озвучка AniLibria');
   });
   assert.equal(await allow.count(),0);
   assert.deepEqual(await voice.locator('option').allTextContents(),['AniLibria · media.test','AniLibria · CVH','Субтитры']);
   await playerChoice.selectOption('cvh');
   assert.match(await frame.getAttribute('src'),/cvh=1/);
   assert.equal(await voice.inputValue(),cvhVoice);
   assert.deepEqual(await voice.locator('option').allTextContents(),['AniLibria · media.test','AniLibria · CVH','Субтитры']);
   assert.equal(await p.evaluate(()=>localStorage.getItem('komi_source_61967')),'Озвучка AniLibria');
   await next.click();
   assert.equal(await allow.count(),0,'the next ordinary episode also needs no extra click');
   assert.match(await frame.getAttribute('src'),/ep=2/,'keep the studio on another player when necessary');
   assert.equal(await voice.inputValue(),'Озвучка AniLibria');
   await next.click();
   assert.match(await frame.getAttribute('src'),/cvh=3/);
   assert.equal(await voice.inputValue(),cvhVoice,'restore intended track when it becomes available');
  }
  assert.deepEqual(errors,[]);
  if(process.env.KOMI_CINEMA_OUTPUT&&[1440,390].includes(width)){
   await p.evaluate(async()=>{
    const demo=animeList.find(x=>x.id==='61967');
    demo.episodes[1].sources['Без рекламы · AniLibria']='https://media.test/approved.webm';
    await openWatchModal('61967',1,1);
    _supabase={
     from(){return {select(){return this},eq(){return this},is(){return this},order(){return this},async limit(){return {data:[],error:null}}}}
    };
    window.KomiComments.mount(61967,{season:1,episodeNumber:2});
   });
   await p.waitForFunction(()=>document.querySelector('#animeVideoPlayer')?.readyState>=1);
   await p.locator('#komiAnimeComments .komi-comments-empty').waitFor();
   await p.locator('.komi-cinema-v7 > .komi-watch-quick-actions').evaluate(x=>x.scrollIntoView({block:innerWidth>1050?'center':'start'}));
   const crop=await p.evaluate(()=>{
    const src=document.querySelector('.komi-cinema-v7 > .komi-watch-quick-actions').getBoundingClientRect();
    const title=document.querySelector('.komi-cinema-v7 > .komi-player-heading').getBoundingClientRect();
    const end=document.querySelector('#komiAnimeComments').getBoundingClientRect();
    const x=Math.max(0,Math.floor(src.left-7)), y=Math.max(0,Math.floor((innerWidth>1050?title.top:src.top)-10));
    return {x,y,width:Math.min(innerWidth-x,Math.ceil(src.right+7-x)),height:Math.min(innerHeight-y,Math.ceil(end.bottom+12-y))};
   });
   await p.screenshot({clip:crop,path:path.join(process.env.KOMI_CINEMA_OUTPUT,width===1440?'Komi-Nizhnyaya-panel-PK.png':'Komi-Nizhnyaya-panel-Telefon.png'),animations:'disabled'});
  }
  await p.close();
 }}finally{await b.close()}
});
