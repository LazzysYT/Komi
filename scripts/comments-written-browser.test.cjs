'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let chromium;try{({chromium}=require('playwright'));}catch{}
const root=path.resolve(__dirname,'..'),origin='https://komianime.online';
const styles=['komi.production.css','komi-living-profile.css','komi-shop-v5.css','komi-shop-v6-goods.css','komi-shop-profile-editions.css','komi-watch-compact-v6.css','komi-comment-design-v17.css'];
const scripts=['komi-shop-catalog.js','komi-comments.js','komi-premium.js'];
const html='<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+styles.map(f=>'<link rel="stylesheet" href="/'+f+'">').join('')+'</head><body><div id="watchModal" class="active komi-watch-page"><div id="watchModalContent"></div></div>'+scripts.map(f=>'<script src="/'+f+'"></script>').join('')+'</body></html>';

test('readable thread, matching cosmetic sample, and one-shot server-confirmed reactions', {skip:!chromium,timeout:25000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
 try{for(const [width,motion] of [[1440,'no-preference'],[390,'no-preference'],[320,'reduce']]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:motion}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.route('**/*',route=>{
   const u=new URL(route.request().url()),f=u.pathname.slice(1);
   if(u.origin!==origin||route.request().method()!=='GET')return route.abort();
   if(u.pathname==='/anime/5114')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
   if(![...styles,...scripts,'icon.svg'].includes(f))return route.abort();
   return route.fulfill({path:path.join(root,f),contentType:f.endsWith('.svg')?'image/svg+xml':f.endsWith('.css')?'text/css; charset=utf-8':'application/javascript; charset=utf-8'});
  });
  await page.goto(origin+'/anime/5114');
  await page.evaluate(()=>{
   window.currentUser={authUserId:'viewer'};
   window.komiReadCachedAvatar=uid=>localStorage.getItem('komi.sidebar.avatar.v1:'+uid)||'';
   localStorage.setItem('komi.sidebar.avatar.v1:viewer',location.origin+'/icon.svg');
   window.pauseAuthors=true;
   window.komiSafeAvatarUrl=url=>new URL(url).protocol==='https:'?url:'';
   const catalog=window.KomiShopCatalog;
   window.KomiShopCatalog={...catalog,checkAnimatedPricing:async()=>true};
   window.reactionWrites=[];window.reactionRows=[];window.releaseInsert=null;window.authorReads=[];
   const rows=[
    {id:101,anime_id:5114,season:1,episode_number:2,user_id:'viewer',author_name:'Укиё',body:'Мне понравилось, как оставили паузу. ||Только для тех, кто досмотрел|| 0:12',created_at:'2026-11-30T19:20:00Z'},
    {id:102,anime_id:5114,season:1,episode_number:2,user_id:'friend',author_name:'Хина',body:'В оригинале здесь почти нет музыки. <b>Текст, не разметка.</b>',created_at:'2026-11-30T19:13:00Z'},
    {id:103,anime_id:5114,season:1,episode_number:2,user_id:'another',author_name:'Псевдоним',body:'Оставлю на завтра.',created_at:'2026-11-30T19:10:00Z'},
    {id:104,anime_id:5114,season:1,episode_number:2,user_id:'fallback',author_name:'Легаси',author_avatar:location.origin+'/icon.svg?legacy',body:'Старый аватар.',created_at:'2026-11-30T19:08:00Z'},
    {id:105,anime_id:5114,season:1,episode_number:2,user_id:'broken',author_name:'Ник',body:'Фото недоступно.',created_at:'2026-11-30T19:06:00Z'},
    {id:199,anime_id:5114,season:1,episode_number:3,user_id:'friend',author_name:'Другой эпизод',body:'Этого здесь быть не должно.',created_at:'2026-11-30T19:20:00Z'}
   ];
   window._supabase={
    auth:{getUser:async()=>({data:{user:{id:window.currentUser?.authUserId}}}),getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})},
    from(table){
     let select='',op='read',data=null,ids=[];
     const q={eq:()=>q,is:()=>q,in(key,values){if(key==='comment_id'||key==='user_id')ids=values;return q;},gt:()=>q,order:()=>q,limit:()=>q,maybeSingle:()=>q,
      select(s){select=s;return q;},insert(v){op='insert';data=v;return q;},delete(){op='delete';return q;},update(v){op='update';data=v;return q;},
      then(a,b){return Promise.resolve().then(async()=>{
       if(op==='insert'){
        window.reactionWrites.push({table,op,data});
        await new Promise(r=>{window.releaseInsert=r;});
        window.reactionRows.push(data);
       }
       if(op==='delete'){window.reactionWrites.push({table,op});window.reactionRows=[];}
       if(table==='komi_comments')return {data:rows};
       if(table==='komi_comment_author_profiles'||table==='komi_profiles'){
        window.authorReads.push({table,select,ids,viewer:window.currentUser?.authUserId});
        if(table==='komi_comment_author_profiles'&&window.missingAuthorView)return {error:{code:'PGRST205'}};
        if(window.failAuthors)return {error:{code:'42501'}};
        if(window.pauseAuthors)await new Promise(resolve=>{window.finishAuthors=resolve;});
        return {data:[
         {user_id:'viewer',username:'Укиё',avatar_url:location.origin+'/icon.svg?t=1700000012345'},
         {user_id:'friend',username:'ХинаСОченьДлиннымНикомКоторыйНеДолженДвигатьШапку'},
         {user_id:'another',username:'ОченьдлинныйНикБезПробелаДляПроверкиУзкойКолонки'},
         {user_id:'fallback',username:'Актуальный ник',avatar_url:location.origin+'/missing.svg'},
         {user_id:'broken',username:'Аватар сломан',avatar_url:location.origin+'/missing.svg'}
        ]};
       }
       if(table==='komi_premium_badges')return {data:[{user_id:'friend'}]};
       if(table==='komi_comment_highlights')return {data:[]};
       if(table==='komi_comment_animated_reactions')return {data:window.reactionRows};
       if(table==='komi_premium_cosmetic_equips'){
        if(select==='commentfx_id')return {data:{commentfx_id:'commentfx_hype'}};
        return {data:[{user_id:'viewer',plate_id:'plate_editor_note'},{user_id:'friend',plate_id:'plate_train_window'}]};
       }
       return {data:[]};
      }).then(a,b)}};
     return q;
    }
   };
   window.KomiPremium.setClient(window._supabase);
   const section=window.KomiComments.mount(5114,{season:1,episodeNumber:2});
   const stage=document.createElement('div');
   stage.className='komi-watch-stage komi-cinema-v7';
   document.querySelector('#watchModalContent').append(stage);
   stage.append(section);
  });
  const written=page.locator('.komi-written-comment');
  await written.first().waitFor();
  assert.equal(await written.count(),5);
  const own=written.filter({has:page.getByText('Укиё',{exact:true})});
  const friend=page.locator('[data-komi-comment-id="102"]');
  await page.waitForFunction(()=>Boolean(window.finishAuthors));
  assert.equal(await page.locator('#komiAnimeComments').getAttribute('aria-busy'),null);
  assert.equal(await own.locator('.komi-written-avatar img').getAttribute('src'),origin+'/icon.svg');
  assert.equal(await friend.locator('.komi-written-author-label').textContent(),'Хина');
  assert.equal(await friend.locator('.komi-written-avatar').textContent(),'Х');
  assert.equal(await friend.locator('.komi-written-avatar img').count(),0);
  await friend.locator('.komi-premium-badge').waitFor();
  assert.equal(await own.locator('.komi-premium-badge').count(),0);
  const initialSpoiler=own.getByRole('button',{name:'Показать скрытый текст'});
  await initialSpoiler.press('Enter');
  await page.evaluate(()=>{
   window.hydrationBefore={
    comment:document.querySelector('[data-komi-comment-id="101"]'),
    badge:document.querySelector('[data-komi-comment-id="102"] .komi-premium-badge'),
    focus:document.activeElement,
    scroll:window.scrollY,
    headers:[...document.querySelectorAll('.komi-written-head')].map(e=>e.offsetHeight)
   };
   const finish=window.finishAuthors;
   window.finishAuthors=null;
   window.pauseAuthors=false;
   finish();
  });
  await page.waitForFunction(()=>document.querySelector('[data-komi-comment-id="104"] .komi-written-author-label')?.textContent==='Актуальный ник');
  assert.deepEqual(await page.evaluate(()=>{
   const before=window.hydrationBefore;
   return {
    sameComment:before.comment===document.querySelector('[data-komi-comment-id="101"]'),
    sameBadge:before.badge===document.querySelector('[data-komi-comment-id="102"] .komi-premium-badge'),
    sameFocus:before.focus===document.activeElement,
    sameScroll:before.scroll===window.scrollY,
    sameHeaders:before.headers.every((h,i)=>h===document.querySelectorAll('.komi-written-head')[i].offsetHeight),
    stillOpen:before.focus.getAttribute('aria-pressed')==='true'
   };
  }),{sameComment:true,sameBadge:true,sameFocus:true,sameScroll:true,sameHeaders:true,stillOpen:true});
  const cachedServerAvatar=origin+'/icon.svg?t=1700000012345';
  const savedAvatar=origin+'/icon.svg?width=320&t=1700000112345';
  assert.equal(await own.locator('.komi-written-avatar img').getAttribute('src'),cachedServerAvatar);
  await page.evaluate(url=>{
   // Same verified owner's cache key written by the profile-save path.
   localStorage.setItem('komi.sidebar.avatar.v1:viewer',url);
   window.KomiComments.refreshAuth();
  },savedAvatar);
  assert.equal(await own.locator('.komi-written-avatar img').getAttribute('src'),savedAvatar);
  assert.equal(await page.evaluate(()=>window.authorReads.length),1,'save repaint does not refetch RLS rows');
  await own.getByRole('button',{name:'Скрыть спойлер'}).press('Enter');
  const legacy=written.filter({has:page.getByText('Актуальный ник',{exact:true})});
  await legacy.scrollIntoViewIfNeeded();
  await legacy.locator('img').waitFor({state:'detached'});
  assert.equal(await legacy.locator('.komi-written-avatar').textContent(),'АН');
  const broken=written.filter({has:page.getByText('Аватар сломан',{exact:true})});
  await broken.scrollIntoViewIfNeeded();
  await broken.locator('img').waitFor({state:'detached'});
  assert.equal(await broken.locator('.komi-written-avatar').textContent(),'АС');
  assert.deepEqual(await page.evaluate(()=>window.authorReads),[{
   table:'komi_comment_author_profiles',select:'user_id,username,avatar_url',ids:[101,102,103,104,105],viewer:'viewer'
  }]);
  const composer=page.getByRole('textbox',{name:'Текст комментария'});
  assert.equal(await composer.evaluate(e=>e.offsetHeight),44);
  await composer.focus();
  await page.waitForFunction(()=>document.querySelector(".komi-comments-input").offsetHeight===96);
  const inputBox=await composer.boundingBox(), actionsBox=await page.locator('.komi-comments-actions').boundingBox();
  assert.ok(actionsBox.y>=inputBox.y+inputBox.height);
  assert.equal(await page.locator('#komiAnimeComments').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(17, 17, 22)');
  assert.equal(await page.locator('#komiAnimeComments').evaluate(e=>getComputedStyle(e).borderTopColor),'rgba(255, 255, 255, 0.08)');
  await composer.fill('Черновик');
  await page.getByRole('button',{name:'Об аниме',exact:true}).click();
  await page.locator('.komi-comments-empty').waitFor();
  assert.equal(await page.locator('.komi-comments-count').isVisible(),false);
  assert.equal(await page.locator('.komi-comments-empty').evaluate(e=>getComputedStyle(e,'::before').content),'none');
  await page.getByRole('button',{name:'Серия 2',exact:true}).click();
  assert.equal(await composer.inputValue(),'Черновик');

  assert.equal(await own.locator('.komi-written-owner-actions button').count(),2);
  assert.equal(await friend.locator('.komi-written-owner-actions').count(),0);
  for(const card of [own,friend,written.filter({has:page.getByText('ОченьдлинныйНикБезПробелаДляПроверкиУзкойКолонки',{exact:true})})]){
   assert.equal(await card.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(17, 17, 22)');
   assert.equal(await card.evaluate(n=>getComputedStyle(n).borderTopColor),'rgba(255, 255, 255, 0.08)');
   assert.equal(await card.locator('.komi-written-head').evaluate(n=>getComputedStyle(n,'::after').content),'none');
  }
  assert.match(await own.getAttribute('class'),/komi-store-plate-editor-note/);
  assert.notEqual(await own.evaluate(n=>getComputedStyle(n,'::before').backgroundColor),await friend.evaluate(n=>getComputedStyle(n,'::before').backgroundColor));
  assert.equal(await friend.locator('.komi-written-body b').count(),0);
  assert.match(await friend.locator('.komi-written-body').textContent(),/<b>Текст, не разметка.<\/b>/);
  const spoiler=own.getByRole('button',{name:'Показать скрытый текст'});
  assert.ok(await spoiler.isVisible());
  await spoiler.press('Enter');assert.equal(await own.getByRole('button',{name:'Скрыть спойлер'}).getAttribute('aria-pressed'),'true');
  assert.equal(await own.locator('.komi-comment-timecode').textContent(),'0:12');

  const chip=own.locator('button[data-komi-reaction-id="commentfx_hype"]');
  const glyph=chip.locator('.komi-react-glyph');
  await chip.focus();
  assert.equal(await glyph.evaluate(el=>getComputedStyle(el).animationName),'none');
  assert.match(await glyph.evaluate(el=>getComputedStyle(el).maskImage),/data:image\/svg\+xml/);
  await chip.press('Enter');await page.waitForFunction(()=>!!window.releaseInsert);
  assert.equal(await chip.getAttribute('aria-pressed'),'false');
  assert.equal(await glyph.evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.evaluate(()=>window.releaseInsert());await page.waitForFunction(()=>document.querySelector('[data-komi-comment-id="101"] [data-komi-reaction-id="commentfx_hype"]')?.getAttribute('aria-pressed')==='true');
  assert.equal(await glyph.evaluate(el=>getComputedStyle(el).animationName),motion==='reduce'?'none':'komi-discussion-hype');
  assert.equal(await chip.evaluate(n=>n===document.activeElement),true);
  await page.waitForFunction(()=>!document.querySelector('[data-komi-fx-playing]'));
  assert.equal(await glyph.evaluate(el=>getComputedStyle(el).animationName),'none');
  await chip.press('Enter');
  await page.waitForFunction(()=>document.querySelector('[data-komi-comment-id="101"] [data-komi-reaction-id="commentfx_hype"]')?.getAttribute('aria-pressed')==='false');
  assert.equal(await glyph.evaluate(el=>getComputedStyle(el).animationName),'none');
  assert.deepEqual(await page.evaluate(()=>window.reactionWrites.map(x=>x.op)),['insert','delete']);
  assert.equal(await page.getByText('Другой эпизод').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);

  // A late RLS-scoped lookup must not leak current-profile data after sign-out.
  await page.evaluate(()=>{window.finishAuthors=null;window.pauseAuthors=true;void window.KomiComments.refresh(5114,true);});
  await page.waitForFunction(()=>Boolean(window.finishAuthors));
  const previousReads=await page.evaluate(()=>window.authorReads.length);
  await page.evaluate(()=>{window.currentUser=null;window.KomiComments.refreshAuth();window.finishAuthors();});
  assert.equal(await composer.isVisible(),false);
  await page.getByRole('button',{name:'Войти, чтобы написать комментарий'}).waitFor();
  assert.equal(await page.getByText('Актуальный ник',{exact:true}).count(),0);
  await page.getByText('Легаси',{exact:true}).waitFor();
  await page.waitForFunction(()=>!document.getElementById('komiAnimeComments').hasAttribute('aria-busy'));
  assert.equal(await page.evaluate(()=>window.authorReads.length),previousReads);
  await page.evaluate(()=>{window.pauseAuthors=false;window.failAuthors=true;window.currentUser={authUserId:'outsider'};window.KomiComments.refreshAuth();});
  await page.waitForFunction(()=>!document.getElementById('komiAnimeComments').hasAttribute('aria-busy'));
  assert.equal(await page.getByText('Легаси',{exact:true}).count(),1);
  assert.equal(await page.getByText('Актуальный ник',{exact:true}).count(),0);
  await page.evaluate(()=>{
   window.failAuthors=false;window.missingAuthorView=true;
   void window.KomiComments.refresh(5114,true);
  });
  await page.getByText('Актуальный ник',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.authorReads.slice(-2).map(read=>read.table)),
   ['komi_comment_author_profiles','komi_profiles']);

  // Reusable fitting button uses exactly the same sprite/class contract.
  await page.evaluate(()=>{
   const chip=document.createElement('button');chip.type='button';chip.className='komi-comment-fx-chip komi-comment-v17-chip komi-fx-commentfx-twist';
   chip.id='localTry';const glyph=document.createElement('i');glyph.className='komi-react-glyph';chip.append(glyph);
   document.querySelector('#watchModalContent').append(chip);
   chip.addEventListener('click',()=>window.KomiComments.playReaction(chip));
  });
  await page.locator('#localTry').press('Enter');
  assert.equal(await page.locator('#localTry i').evaluate(el=>getComputedStyle(el).animationName),motion==='reduce'?'none':'komi-discussion-twist');
  if(width===1440&&process.env.KOMI_COMMENT_SHOT)await page.locator('#komiAnimeComments').screenshot({path:process.env.KOMI_COMMENT_SHOT,animations:'disabled'});
  await page.close();
 }}finally{await browser.close();}
});
