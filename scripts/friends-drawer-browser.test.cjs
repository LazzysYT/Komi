'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
test('community drawer stays usable and sends one request at 320, 390 and 1440px',{timeout:45000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROME||undefined});
 const root=path.resolve(__dirname,'..');
 try{for(const width of [320,390,1440]){
  const p=await browser.newPage({viewport:{width,height:780},reducedMotion:'reduce'});
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin!=='https://komianime.online'||u.pathname.startsWith('/api/'))return r.fulfill({status:404,body:'{}',contentType:'application/json'});
   const f=path.join(root,u.pathname==='/'?'index.html':u.pathname.slice(1));
   return fs.existsSync(f)&&fs.statSync(f).isFile()?r.fulfill({path:f}):r.abort();
  });
  await p.goto('https://komianime.online/',{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>typeof openFriendsDrawer==='function'&&typeof renderFriendsDrawer==='function');
  await p.evaluate(()=>{currentUser=null; openFriendsDrawer();});
  const dialog=p.getByRole('dialog',{name:'Люди и друзья',exact:true});
  await dialog.waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Войти',exact:true}).isVisible(),true);
  assert.equal(await dialog.getByRole('button',{name:'Закрыть',exact:true}).evaluate(x=>x===document.activeElement),true);
  await p.evaluate(()=>{
   currentUser={username:'fixture_owner',authUserId:'fixture-auth'};
   komiCommunityState={owner:currentUser.authUserId,status:'ready',request:null};
   protectedFriendList={owner:currentUser.authUserId,idsByName:new Map([['friend_fixture','friend-id']])};
   protectedFriendSent={owner:currentUser.authUserId,names:new Set()};
   renderHeaderUser();
   userProfiles.friend_fixture={displayName:'Артём'};
   const names=['friend_fixture','google_86753123',...Array.from({length:22},(_,i)=>'viewer_'+i)];
   userProfiles.google_86753123={displayName:'Пример ника с достаточно длинным именем',avatar:'https://komianime.online/not-an-avatar.png'};
   komiCommunityVerifiedNames=new Set(names);
   window.__requestCount=0;
   sendFriendRequest=async()=>{window.__requestCount++; await new Promise(r=>window.__finishRequest=r);return 'sent';};
   renderFriendsDrawer();
  });
  const search=dialog.getByRole('searchbox');
  await search.fill('@АРТЕМ');
  assert.equal(await dialog.locator('.komi-friends-person').count(),1);
  assert.ok((await dialog.locator('.komi-friends-person').innerText()).includes('Артём'));
  assert.equal(await search.evaluate(e=>getComputedStyle(e).outlineStyle),'none');
  await search.fill('');
  await dialog.getByRole('button',{name:'Мои друзья'}).click();
  assert.equal(await dialog.getByRole('button',{name:'Мои друзья'}).getAttribute('aria-pressed'),'true');
  assert.equal(await dialog.locator('.komi-friends-person').count(),1);
  await dialog.getByRole('button',{name:'Все участники'}).click();
  const geometry=await dialog.evaluate(d=>{
   const rect=d.getBoundingClientRect(), body=d.querySelector('.komi-friends-body');
   return {l:rect.left,r:rect.right,w:innerWidth, scroll:body.scrollHeight>body.clientHeight,
      horizontal:body.scrollWidth>body.clientWidth+1};
  });
  assert.ok(geometry.l>=0&&geometry.r<=geometry.w+1&&geometry.scroll&&!geometry.horizontal,JSON.stringify(geometry));
  if(width<540)assert.equal(await dialog.evaluate(d=>{const e=document.elementFromPoint(innerWidth/2,innerHeight-10);return d.contains(e)?true:[e?.outerHTML?.slice(0,180),getComputedStyle(d).zIndex,d.getBoundingClientRect().bottom,[e,e?.parentElement,e?.parentElement?.parentElement].filter(Boolean).map(n=>[n.className,getComputedStyle(n).zIndex])] }),true,'the mobile nav cannot cover the drawer');
  if(process.env.KOMI_FRIENDS_SHOT && (width===390||width===1440))
   await p.screenshot({path:path.join(process.env.KOMI_FRIENDS_SHOT,'friends-'+width+'.png')});
  await search.fill('google_86753123');
  assert.equal(await dialog.locator('.komi-friends-person').count(),0);
  await search.fill('пример ника');
  assert.equal(await dialog.locator('.komi-friends-person').count(),1);
  assert.equal((await dialog.locator('.komi-friends-person').innerText()).includes('google_86753123'),false);
  await p.waitForFunction(()=>document.querySelector('.komi-friends-avatar img')?.getAttribute('src')==='/icon.svg');
  const add=dialog.getByRole('button',{name:'Добавить в друзья: Пример ника с достаточно длинным именем'});
  await add.click();
  await p.evaluate(()=>{void requestCommunityFriend('google_86753123');void requestCommunityFriend('google_86753123');});
  assert.equal(await p.evaluate(()=>window.__requestCount),1);
  await p.evaluate(()=>window.__finishRequest());
  await dialog.locator('.komi-friends-status').filter({hasText:'Заявка отправлена'}).waitFor();
  assert.equal(await add.count(),0);
  await p.keyboard.press('Escape');
  assert.equal(await dialog.count(),0);
  await p.close();
 }}finally{await browser.close();}
});
