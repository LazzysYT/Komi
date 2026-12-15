const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
// Use the same valid video fixture as the dedicated native player tests.
const tinyVideo=Buffer.from(fs.readFileSync(path.join(__dirname,'player-ux-browser.cjs'),'utf8')
  .match(/body:Buffer\.from\('([A-Za-z0-9+/=]+)','base64'\)/)[1],'base64');

async function checkCommentCooldown(page) {
 await page.waitForFunction(() => typeof window.KomiComments?.mount === 'function');
 await page.evaluate(() => {
   const originalSupabase = _supabase;
   const originalUser = currentUser;
   currentUser = { username:'ci_commenter', authUserId:'ci-commenter' };
   _supabase = {
     from(table) {
       if (table !== 'komi_comments') throw Error('Unexpected table: ' + table);
       return {
         select() { return this; },
         eq() { return this; },
         order() { return this; },
         async limit() { return {data:[],error:null}; },
         async insert() {
           return {error:{code:'PT429',message:'Подождите 10 секунд перед следующим комментарием.'}};
         }
       };
     },
     rpc() { return { abortSignal:async () => ({data:0}) }; }
   };
   window.KomiComments.mount(921102);
   document.getElementById('watchModal').classList.add('active');
   window.restoreCommentFixture = () => {
     closeWatchModal();
     _supabase = originalSupabase;
     currentUser = originalUser;
     delete window.restoreCommentFixture;
   };
 });
 try {
   const comments = page.locator('#komiAnimeComments');
   const input = comments.getByRole('textbox', {name:'Текст комментария'});
   const send = comments.getByRole('button', {name:'Отправить'});
   await input.fill('Черновик комментария');
   await send.click();
   await comments.getByText('Подождите 10 секунд перед следующим комментарием.').waitFor();
   assert.equal(await input.inputValue(), 'Черновик комментария');
   assert.equal(await send.isEnabled(), true);
   await page.evaluate(() => {
     currentUser = null;
     window.KomiComments.refreshAuth();
   });
   assert.equal(await input.isVisible(), false, 'The guest composer stays hidden by the full player cascade');
   assert.equal(await send.isVisible(), false);
   assert.equal(await comments.getByRole('button', {name:'Войти, чтобы написать комментарий'}).isVisible(), true);
 } finally {
   await page.evaluate(() => window.restoreCommentFixture());
 }
}

async function checkNotifications(page) {
 await page.evaluate(() => {
   const originalSupabase = _supabase;
   const originalLoadFriends = loadProtectedFriends;
   const owner = { username:'ci_notifications', authUserId:'ci-notification-owner' };
   const notification = { message:'Сообщение <img src=x>', created_at:'2026-01-01T12:00:00Z' };
   let unread = true;
   const updates = [];
   currentUser = owner;
   loadProtectedFriends = async () => {};
   _supabase = {
     from(table) {
       if (table !== 'komi_notifications') throw Error('Unexpected table: ' + table);
       let fields, recipient;
       return {
         select() { return this; },
         update(value) { fields = value; return this; },
         eq(column, value) {
           if (column !== 'recipient_id') throw Error('Missing recipient filter');
           recipient = value;
           return this;
         },
         is(column, value) {
           if (column !== 'read_at' || value !== null) throw Error('Missing unread filter');
           if (!fields) return this;
           updates.push({ fields, recipient });
           if (updates.length === 1) return Promise.resolve({ error:Error('Temporary failure') });
           unread = false;
           return Promise.resolve({ error:null });
         },
         order() { return this; },
         async limit() {
           const data = recipient === owner.authUserId && unread ? [notification] : [];
           return { data, count:data.length, error:null };
         }
       };
     },
     rpc() { return { abortSignal:async () => ({data:0}) }; }
   };
   renderHeaderUser();
   window.komiNotificationTest = {
     updates,
     async switchAccount() {
       clearKomiAccountData(owner);
       currentUser = { username:'ci_other', authUserId:'ci-other-owner' };
       updateNotificationsUI();
       await loadAccountNotifications();
     },
     restore() {
       clearKomiAccountData(currentUser);
       currentUser = null;
       loadProtectedFriends = originalLoadFriends;
       _supabase = originalSupabase;
       renderHeaderUser();
       updateNotificationsUI();
       delete window.komiNotificationTest;
     }
   };
 });
 try {
   await page.locator('#komiHeaderNotifications').click();
   assert.equal(await page.locator('#komiHeaderNotifications').getAttribute('aria-expanded'),'true');
   const list = page.locator('#notifListContainer');
   await list.getByText('Сообщение <img src=x>', { exact:false }).waitFor();
   assert.equal(await list.locator('img').count(), 0);
   const mark = page.getByRole('button', { name:'Отметить прочитанными' });
   await mark.focus();
   await mark.press('Enter');
   await page.getByText('Не удалось обновить уведомления.', { exact:false }).waitFor();
   assert.equal(await mark.isEnabled(), true);
   // The mobile notification control may be in the header's offscreen scroll layer.
   // Keyboard activation is the existing accessible path; desktop still tests click.
   if (page.viewportSize()?.width <= 390) {
     await mark.focus();
     await mark.press('Enter');
   } else await mark.click();
   await list.getByText('Нет новых уведомлений').waitFor();
   const updates = await page.evaluate(() => window.komiNotificationTest.updates);
   assert.equal(updates.length, 2);
   for (const { recipient, fields } of updates) {
     assert.equal(recipient, 'ci-notification-owner');
     assert.deepEqual(Object.keys(fields), ['read_at']);
     assert.ok(Number.isFinite(Date.parse(fields.read_at)));
   }
   await page.evaluate(() => window.komiNotificationTest.switchAccount());
   assert.equal(await page.locator('#notifDropdown').isVisible(), false);
   assert.equal(await page.locator('#komiTopNotifBadge').isVisible(), false);
 } finally {
   await page.evaluate(() => window.komiNotificationTest.restore());
 }
}

(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME ? {executablePath:process.env.KOMI_CHROME}:{})});
 const output=path.join(__dirname,'../browser-test-results');fs.mkdirSync(output,{recursive:true});
 try {
  for(const width of [1440,768,390,375]) {
   const page=await browser.newPage({viewport:{width,height:900}});const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(() => {
     localStorage.setItem('komi_current_user', JSON.stringify({username:'legacy',authUserId:'forged-id'}));
   });
   await page.route('https://**/*',route=>route.fulfill({status:200,contentType:'application/json',body:'{}'}));
   await page.route(/^https:\/\/media\.test\/[ab]\.webm$/,route=>route.fulfill({
     status:200,contentType:'video/webm',headers:{'access-control-allow-origin':'*'},body:tinyVideo
   }));
   // The daily hero waits for a decoded wide still before changing frames.
   // Keep that browser path real while making remote artwork deterministic.
   await page.route(/\/assets\/hero\/daily\/[1-9]\d{0,11}-[A-Za-z0-9]+\.webp$/,route=>route.fulfill({
     status:200,contentType:'image/svg+xml',
     body:'<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="#181820"/><path d="M0 600L480 180L940 720H0Z" fill="#394050"/></svg>'
   }));
   await page.route(/^https:\/\/media\.test\/player\?/,route=>route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<button type="button" style="margin:80px">Запустить видео</button><script>document.querySelector("button").onclick = event => { event.target.textContent = "Видео запущено"; };</script>'}));
   await page.goto(process.env.KOMI_TEST_URL || 'http://127.0.0.1:8765');
   await page.waitForFunction(()=>typeof bindKomiPlayer==='function');
   assert.equal(await page.evaluate(() => currentUser), null, 'Cached legacy identity must not sign the visitor in');
   if (width === 1440) {
     const direct = await browser.newPage({viewport:{width:1280,height:800}});
     await direct.route('https://**/*',route=>route.fulfill({status:200,contentType:'application/json',body:'{}'}));
     const base=process.env.KOMI_TEST_URL || 'http://127.0.0.1:8765';
     await direct.goto(base+'#shop');
     await direct.waitForSelector('#anicoin-title');
     assert.equal(await direct.evaluate(()=>currentView),'shop','Direct #shop must show store');
     await direct.goto(base+'#catalog');
     await direct.waitForFunction(()=>currentView==='catalog');
     assert.ok(await direct.locator('#mainContainer h1').count());
     await direct.goto(base+'#profile');
     const guestProfile=direct.locator('#profile.komi-profile-guest');
     await guestProfile.waitFor({state:'visible'});
     assert.equal(await direct.locator('#authModal.active').count(),0,
       'Guest profile waits for an explicit sign-in choice');
     await guestProfile.getByRole('button',{name:'Войти в профиль',exact:true}).click();
     await direct.waitForSelector('#authModal.active');
     await direct.close();
   }
   const favicon=await page.locator('link[rel="icon"]').getAttribute('href');
   assert.equal(favicon,'/icon.svg','Monochrome favicon must resolve from nested pages');
   const faviconResponse=await page.request.get(new URL(favicon,page.url()).href);
   assert.equal(faviconResponse.status(),200);
   assert.match(await faviconResponse.text(),/<path[^>]+fill="#fff"/,'The browser icon has a white K');
   assert.equal(await page.locator('#rouletteImage').getAttribute('src'),'/anime-artwork.svg');
   assert.equal(await page.locator('#rouletteImage').getAttribute('alt'),'Обложка случайного аниме');
   await page.waitForFunction(()=>document.getElementById('authModal').hasAttribute('inert'));
   const initialA11y=await page.evaluate(()=>({
      modalHidden:document.getElementById('authModal').getAttribute('aria-hidden'),
      modalInert:document.getElementById('authModal').hasAttribute('inert'),
      drawerInert:document.getElementById('komiFriendsDrawer').hasAttribute('inert'),
      drawerHidden:getComputedStyle(document.getElementById('komiFriendsDrawer')).visibility
   }));
   assert.equal(initialA11y.modalHidden,'true');
   assert.equal(initialA11y.modalInert,true);
   assert.equal(initialA11y.drawerInert,true);
   assert.equal(initialA11y.drawerHidden,'hidden');
   if (width === 1440 || width === 390) await checkNotifications(page);
   if (width === 1440) {
     await checkCommentCooldown(page);
     const friends = await page.evaluate(() => {
       const originalUser=currentUser;
       const origCommunityState=komiCommunityState;
       const origVerified=komiCommunityVerifiedNames;
       const origSent=protectedFriendSent;
       const names=['ci_verified_visitor','ci_legacy_visitor'];
       const originals=names.map(name=>userProfiles[name]);
       const search=document.getElementById('komiFriendsSearch');
       const originalQuery=search.value;
       const originalTab=komiFriendsTab;
       try {
         currentUser={username:'ci_test_owner',authUserId:'ci-auth-uid'};
         komiCommunityState={owner:currentUser.authUserId,status:'ready',request:null};
         userProfiles[names[0]]={displayName:'Проверенный друг',avatar:'https://example.com/ci.jpg'};
         userProfiles[names[1]]={displayName:'Старый профиль',avatar:''};
         komiCommunityVerifiedNames=new Set([names[0]]);
         protectedFriendSent={owner:currentUser.authUserId,names:new Set()};
         komiFriendsTab='all';
         search.value='';
         renderFriendsDrawer();
         const list=document.getElementById('komiFriendsDrawerList');
         const verified=list.querySelector('.komi-friends-person:has(.komi-friends-add)');
         const unverified=[...list.querySelectorAll('.komi-friends-person')].find(el=>el.textContent.includes('Старый профиль'));
         const before={
           addVisible:verified?.textContent.includes('Проверенный друг'),
           legacyAbsent:!unverified
         };
         protectedFriendSent.names.add(names[0]);
         renderFriendsDrawer();
         const pending=[...list.querySelectorAll('.komi-friends-person')].find(el=>el.textContent.includes('Проверенный друг'));
         search.value='Проверенный';
         renderFriendsDrawer();
         const searched=[...list.querySelectorAll('.komi-friends-person')].some(el=>el.textContent.includes('Проверенный друг'));
         return {...before,pending:pending?.textContent.includes('Заявка отправлена') && !pending.querySelector('.komi-friends-add'),searched};
       } finally {
         names.forEach((name,i)=>{if(originals[i]===undefined)delete userProfiles[name];else userProfiles[name]=originals[i]});
         komiCommunityState=origCommunityState;
         komiCommunityVerifiedNames=origVerified;
         protectedFriendSent=origSent;
         currentUser=originalUser;
         komiFriendsTab=originalTab;
         search.value=originalQuery;
         renderFriendsDrawer();
       }
     });
     assert.equal(friends.addVisible,true,'Verified Komi profiles must have Add friend button');
     assert.equal(friends.legacyAbsent,true,'Unverified cached legacy profiles must not appear in the community list');
     assert.equal(friends.pending,true,'Sent friend requests must show pending state');
     assert.equal(friends.searched,true,'Friend search must match display names');

     const profile = await page.evaluate(async () => {
       const originalUser=currentUser, originalSupabase=_supabase, originalDraft=avatarDraft;
       const username='ci_profile_owner',uid='ci-auth-profile';
       const originalProfile=userProfiles[username];
       const wrapper=document.createElement('div');
       wrapper.innerHTML='<input id="newDisplayName" value="Профиль Komi"><input id="newStatusText" value="Проверка">';
       document.body.append(wrapper);
       const saved={};
       try {
         currentUser={username,authUserId:uid};
         userProfiles[username]={avatar:'',status:'Новичок'};
         avatarDraft={owner:uid,image:Promise.resolve(new Blob(['jpeg'],{type:'image/jpeg'})),url:null};
         _supabase={
           from(table) {
             if(table!=='komi_profiles')throw Error('Unexpected table '+table);
             return {update(fields) {
               saved.fields=fields;
               return {eq(key,value) {
                 saved.ownerFilter={key,value};
                 return {select() {return {maybeSingle:async()=>({
                   data:{...fields,created_at:new Date().toISOString()},error:null
                 })}}};
               }};
             }};
           },
           storage:{from(bucket) {
             saved.bucket=bucket;
             return {
               upload:async(path,blob,opts)=>{saved.upload={path,contentType:opts.contentType};return {error:null}},
               getPublicUrl:()=>({data:{publicUrl:'https://cdn.example.com/avatars/ci.jpg'}})
             };
           }}
         };
         await updateUserProfile();
         return {name:userProfiles[username]?.displayName,
           avatar:userProfiles[username]?.avatar,fields:saved.fields,
           owner:saved.ownerFilter,bucket:saved.bucket,upload:saved.upload};
       } finally {
         currentUser=originalUser;
         _supabase=originalSupabase;
         avatarDraft=originalDraft;
         if(originalProfile===undefined)delete userProfiles[username];else userProfiles[username]=originalProfile;
         wrapper.remove();
         render();
       }
     });
     assert.equal(profile.name,'Профиль Komi','Display name must save independently');
     assert.equal(profile.owner?.key,'user_id');
     assert.equal(profile.owner?.value,'ci-auth-profile','Profile updates must target the current auth uid');
     assert.equal(profile.bucket,'avatars');
     assert.equal(profile.upload?.contentType,'image/jpeg');
     assert.ok(profile.upload?.path.startsWith('ci-auth-profile/'),'Avatar uploads must use their owner folder');
     assert.ok(profile.avatar.startsWith('https://cdn.example.com/'),'Saved profile must use uploaded avatar URL');
   }
   await page.evaluate(()=>openAuthModal('login'));
   await page.waitForFunction(()=>!document.getElementById('authModal').hasAttribute('inert'));
   await page.evaluate(()=>closeAuthModal());
   await page.waitForFunction(()=>document.getElementById('authModal').hasAttribute('inert'));
   await page.evaluate(()=>{location.hash='#shop'});
   await page.waitForSelector('#anicoin-title');
   await page.evaluate(()=>{location.hash='#catalog'});
   await page.waitForFunction(()=>currentView==='catalog');
   await page.evaluate(()=>{location.hash=''});
   await page.waitForFunction(()=>currentView==='home');

   // Home genre links open the existing catalog with the chosen filter.
   // Precise year, sort, category and advanced controls belong to that catalog.
   await page.evaluate(async () => {
     // Complete the stubbed startup first so its failure state cannot
     // overwrite the complete catalog fixture injected for navigation tests.
     await initialCatalogPromise;
     loadDataFromCloud=async()=>{};
     animeList=[
       {id:'101',title:'Сериал 2026',originalTitle:'Series 2026',poster:'',genres:['Экшен'],year:'2026',type:'Сериал',shikiRating:8.4,episodeCount:2},
       {id:'102',title:'Фильм 2025',poster:'',genres:['Драма'],year:'2025',type:'Фильм',shikiRating:8.8,episodeCount:1}
     ];
     catalogInitialLoadFailed=false;
     catalogInitialLoadComplete=true;komiCatalogSearchReady=true;komiHomeCatalogReady=true;
     catalogFilterGenre='Все';catalogFilterYear='Все';catalogFilterType='Все';
     catalogSearchQuery='';catalogSort='popular';catalogCollection='all';catalogCategory='all';
     komiShowAdvancedFilters=false;
     render();
   });
   const homeMoods=page.locator('.komi-home-storefront .komi-home-genres-section a.komi-home-filter-pill');
   assert.equal(await homeMoods.count(),10,'Home must render all ten mood links');
   assert.equal(await homeMoods.evaluateAll(nodes=>nodes.every(node=>node.tagName==='A')),true,
     'Genre navigation must use keyboard-accessible native links');
   assert.equal(await page.locator('.komi-home-storefront .komi-catalog-tools, #komiHomeQuickFilters, #komiCatalogGrid').count(),0,
     'Full filters and the catalog grid must not compete with the home shelves');
   const actionMood=page.locator('.komi-home-genres-section [data-komi-mood-genre="Экшен"]');
   const moodUrl=new URL(await actionMood.getAttribute('href'),page.url());
   assert.equal(moodUrl.pathname,'/catalog');
   assert.equal(moodUrl.searchParams.get('genre'),'Экшен');
   await page.locator('.komi-home-genre-menu > summary').click();
   await actionMood.focus();
   await actionMood.press('Enter');
   await page.waitForFunction(()=>currentView==='catalog' && catalogFilterGenre==='Экшен');
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),1,
     'Selecting a mood must filter using the existing catalog records');
   await page.evaluate(()=>navigate('home'));
   const genreSummary=page.locator('.komi-home-genre-menu > summary');
   await genreSummary.locator('[data-komi-home-genre-count]').waitFor({state:'visible'});
   assert.equal(await actionMood.getAttribute('aria-current'),'true','Home must reflect the active catalog genre');
   await genreSummary.click();
   await page.getByRole('button',{name:'Сбросить жанр'}).click();
   assert.ok(await genreSummary.evaluate(node=>node===document.activeElement),'Reset returns keyboard focus to the disclosure');
   assert.equal(await genreSummary.locator('[data-komi-home-genre-count]').isVisible(),false);
   assert.equal(await page.evaluate(()=>catalogFilterGenre),'Все');
   await genreSummary.click();
   await actionMood.press('Enter');
   await page.waitForFunction(()=>currentView==='catalog' && catalogFilterGenre==='Экшен');
   assert.equal(new URL(page.url()).searchParams.get('genre'),'Экшен',
     'Mood filter must persist in the catalog URL');
   const genreChip=page.locator('#catalog [data-komi-chip-genre="Экшен"]');
   assert.equal(await genreChip.getAttribute('aria-pressed'),'true',
     'Selected mood must show a clearable chip');
   await genreChip.click();
   await page.waitForFunction(()=>catalogFilterGenre==='Все');
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),2,
     'Clearing the genre must restore both catalog records');

   // Test the real search, URL state, keyboard layout, and clearing without losing filters.
   const catalogSearch=page.locator('#komiCatalogSearchInput');
   const clearSearch=page.locator('#komiCatalogClearSearch');
   await catalogSearch.focus();
   const searchGeometry=()=>page.locator('#komiCatalogSearchInput').evaluate(el=>{
     const wrapper=el.parentElement, icon=wrapper.querySelector(':scope > svg'), clear=wrapper.querySelector('button'), clearIcon=clear.querySelector('svg');
     const field=el.getBoundingClientRect(), glass=wrapper.getBoundingClientRect(), left=icon.getBoundingClientRect(), right=clear.getBoundingClientRect();
     const style=getComputedStyle(el), shell=getComputedStyle(wrapper), clearStyle=getComputedStyle(clear);
     return {
       fieldStyle:[style.borderTopWidth,style.outlineStyle,style.boxShadow,style.backgroundColor],
       noInnerFrame:style.borderTopWidth==='0px'&&style.outlineStyle==='none'&&style.boxShadow==='none'&&style.backgroundColor==='rgba(0, 0, 0, 0)',
       focused:document.activeElement===el && (shell.outlineStyle==='solid' && parseFloat(shell.outlineWidth)>=2 || shell.borderTopColor==='rgb(245, 245, 245)'),
       iconInline:getComputedStyle(icon).position==='static'&&left.right+6<=field.left,
       fieldInside:field.left>=glass.left&&field.right<=glass.right+1,
       clearSeparated:clearStyle.display==='none'||(right.left>=field.right+6&&right.right<=glass.right+1&&getComputedStyle(clearIcon).position==='static'&&Math.abs(clearIcon.getBoundingClientRect().left+clearIcon.getBoundingClientRect().width/2-right.left-right.width/2)<=2),
       fieldWidth:field.width
     };
   });
   let geometry=await searchGeometry();
   assert.ok(geometry.noInnerFrame&&geometry.focused&&geometry.iconInline&&geometry.fieldInside&&geometry.clearSeparated&&geometry.fieldWidth>100,JSON.stringify(geometry));
   await catalogSearch.fill('series');
   await page.waitForFunction(()=>document.querySelectorAll('#komiCatalogGrid .komi-catalog-card').length===1);
   assert.match(await page.locator('#komiCatalogGrid').textContent(),/Сериал 2026/);
   assert.equal(new URL(page.url()).searchParams.get('q'),'series');
   assert.equal(await page.locator('#komiCatalogCount').textContent(),'Найдено: 1');
   assert.equal(await page.locator('#komiCatalogHeadingCount').isVisible(),false,'Only one result count is visible');
   assert.doesNotMatch(await page.locator('#komiCatalogSearchStatus').textContent(),/Найдено:/);
   geometry=await searchGeometry();
   assert.ok(geometry.noInnerFrame&&geometry.iconInline&&geometry.fieldInside&&geometry.clearSeparated&&geometry.fieldWidth>100,JSON.stringify(geometry));
   await catalogSearch.fill('abkmv');
   await page.waitForFunction(()=>document.querySelector('#komiCatalogGrid .komi-catalog-card')?.textContent.includes('Фильм 2025'));
   await clearSearch.click();
   assert.equal(await catalogSearch.inputValue(),'');
   assert.equal(await clearSearch.isVisible(),false);
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),2);
   assert.equal(new URL(page.url()).searchParams.has('q'),false);
   assert.equal(await catalogSearch.evaluate(el=>document.activeElement===el),true);
   if (width>=768) {
     const top=page.locator('.komi-journey-nav');
     assert.deepEqual(await top.locator('a').evaluateAll(links=>links.map(link=>link.getAttribute('aria-label'))),['Главная','Каталог','Мои списки','Коллекции']);
     assert.equal(await top.getByRole('link',{name:'Каталог'}).getAttribute('aria-current'),'page');
     assert.equal(await page.locator('.komi-side-nav.komi-icon-rail').isVisible(),false);
   }

   const mobileFilters=async values=>{
     await page.locator('.komi-mobile-filter-trigger').click();
     const panel=page.locator('#komiMobileSheet .komi-mobile-sheet-panel');
     await panel.waitFor({state:'visible'});
     for(const [label,value] of Object.entries(values))await panel.getByLabel(label,{exact:true}).selectOption(value);
     await page.locator('.komi-mobile-sheet-apply').click();
     await panel.waitFor({state:'hidden'});
   };
   const moreFilters=page.locator('#komiCatalogMoreFilters');
   const desktopCategory=async value=>{
     if (await moreFilters.getAttribute('aria-expanded')==='false') await moreFilters.click();
     await page.locator('#komiCatalogCategory').selectOption(value);
   };
   if(width<=768){
     assert.equal(await page.locator('#catalog .komi-catalog-basic').isVisible(),false);
     assert.equal(await page.locator('#catalog .komi-catalog-quick-chips').isVisible(),true);
     const search=await catalogSearch.locator('..').boundingBox();
     const button=await page.locator('.komi-mobile-filter-trigger').boundingBox();
     assert.ok(search&&button&&search.x+search.width<=button.x+1&&Math.abs(search.y-button.y)<=3,'Search and filters share one row');
     await mobileFilters({'Год':'2026'});
   }else await page.locator('#komiCatalogYear').selectOption('2026');
   await page.waitForFunction(()=>currentView==='catalog' && catalogFilterYear==='2026');
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),1);
   assert.equal(new URL(page.url()).searchParams.get('year'),'2026');
   await catalogSearch.fill('Фильм—2025');
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),0);
   await catalogSearch.press('Escape');
   assert.equal(await catalogSearch.inputValue(),'');
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),1);
   assert.equal(new URL(page.url()).searchParams.get('year'),'2026','Clearing text must preserve the year filter');

   if(width<=768)await mobileFilters({'Сортировка':'rating'});
   else{
     const sort=page.locator('#komiCatalogSort');
     await sort.focus();
     await page.evaluate(()=>render());
     assert.equal(await sort.evaluate(el=>el===document.activeElement),true);
     await sort.selectOption('rating');
   }
   await page.waitForFunction(()=>currentView==='catalog' && catalogSort==='rating');
   assert.equal(await page.evaluate(()=>catalogFilterYear),'2026',
     'Sorting must preserve the previously chosen year');
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),1);
   assert.equal(new URL(page.url()).searchParams.get('sort'),'rating');

   if(width<=768)await mobileFilters({'Доступность':'movies'});
   else await desktopCategory('movies');
   await page.waitForFunction(()=>currentView==='catalog' && catalogCategory==='movies');
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),0,
     'Catalog category must combine with the chosen year rather than discard it');
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-empty').isVisible(),true);
   if(width<=768)await mobileFilters({'Год':'Все'});
   else await page.locator('#komiCatalogYear').selectOption('Все');
   await page.waitForFunction(()=>catalogFilterYear==='Все' && catalogCategory==='movies');
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),1);
   assert.match(await page.locator('#komiCatalogGrid .komi-catalog-card').textContent(),/Фильм 2025/);

   if(width <= 768) {
     await page.locator('.komi-mobile-filter-trigger').click();
     await page.locator('#komiMobileSheet .komi-mobile-sheet-panel').waitFor({state:'visible'});
     const filters=page.getByRole('dialog',{name:'Фильтры каталога'});
     const names=['Жанр','Год','Тип','Сортировка','Доступность','Язык озвучки','Статус выхода','Возрастной рейтинг'];
     assert.equal(await filters.getByRole('combobox').count(),names.length);
     for(const name of names) assert.equal(await filters.getByRole('combobox',{name,exact:true}).count(),1,
       'Phone sheet exposes '+name);
     await page.locator('.komi-mobile-sheet-apply').click();
   } else {
     if (await moreFilters.getAttribute('aria-expanded')==='false') await moreFilters.click();
     assert.equal(await page.locator('#komiCatalogAdvanced').isVisible(),true,
       'All filters must reveal the real catalog filter panel');
   }
   assert.equal(await page.locator('#komiCatalogGenre, #komiCatalogYear, #komiCatalogType, #komiCatalogSort, #komiCatalogCategory, #komiCatalogAudio').count(),6,
     'Advanced filters retain all original dimensions and availability');
   await page.evaluate(()=>{
     animeList[0].syncStatus='synced';animeList[1].syncStatus='synced';
     animeList.push({id:'103',title:'Анонс 2099',year:'2099',type:'Фильм',episodeCount:0,syncStatus:'no_match',genres:['Драма'],poster:''});
     ++komiCatalogRevision;render();
   });
   if(width<=768)await mobileFilters({'Доступность':'announced'});
   else await page.locator('#catalog [data-komi-category="announced"]').click();
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),1);
   assert.match(await page.locator('#komiCatalogGrid').textContent(),/Анонс 2099/);
   if(width<=768)await mobileFilters({'Доступность':'watchable'});
   else await desktopCategory('watchable');
   assert.equal(await page.locator('#komiCatalogGrid .komi-catalog-card').count(),2);
   assert.doesNotMatch(await page.locator('#komiCatalogGrid').textContent(),/Анонс 2099/);
   assert.equal(new URL(page.url()).pathname,'/catalog');
   await page.evaluate(()=>navigate('home'));
   await page.waitForSelector('.komi-home-storefront .komi-home-genres-section');
   assert.equal(await page.locator('#komiCatalogAdvanced, #komiCatalogGrid').count(),0);
   const footer=page.locator('body > .komi-public-footer');
   await footer.scrollIntoViewIfNeeded();
   await page.evaluate(()=>window.scrollTo(0,document.scrollingElement.scrollHeight));
   await page.waitForFunction(()=>{
     const f=document.querySelector('body > .komi-public-footer');
     return f&&f.getBoundingClientRect().bottom<=innerHeight+2;
   });
   const footerGeometry=await footer.evaluate(el=>{
     const fab=document.querySelector('#komiTopFriends'), fr=fab.getBoundingClientRect();
     const overlaps=(r,s)=>r.width>0&&r.height>0&&s.width>0&&s.height>0&&r.left<s.right&&r.right>s.left&&r.top<s.bottom&&r.bottom>s.top;
     const links=[...el.querySelectorAll('a')];
     return {links:links.map(a=>a.getAttribute('href')),
       clipped:links.some(a=>{const r=a.getBoundingClientRect();return r.left<0||r.right>innerWidth+1||r.bottom>innerHeight+1;}),
       overlap:[...links,...el.querySelectorAll('button,strong')].some(a=>overlaps(a.getBoundingClientRect(),fr)),
       duplicateNav:document.querySelectorAll('.komi-home-storefront .komi-home-support-links').length,
       horizontalOverflow:document.documentElement.scrollWidth>innerWidth+2};
   });
   assert.deepEqual(footerGeometry.links,['/','/catalog','/schedule','/#mine','/collection','/shop','/premium.html','/about','/contacts','/partners','/security','/copyright','https://www.tiktok.com/@komi_animeofficial','https://t.me/+X9yUQPEBldo2MzNi'],JSON.stringify(footerGeometry));
   assert.ok(!footerGeometry.clipped&&!footerGeometry.overlap&&!footerGeometry.duplicateNav&&!footerGeometry.horizontalOverflow,JSON.stringify(footerGeometry));
   await page.evaluate(()=>window.scrollTo(0,0));

   await page.evaluate(()=>{
    const hostileMetadata = '<img data-komi-injected src=x>';
    const watchFixture={id:'1',title:'Проверка аниме '+hostileMetadata,originalTitle:'Test',poster:'https://media.test/poster.jpg',
      genres:[hostileMetadata],year:'2026',shikiRating:8.2,type:'Сериал',episodeCount:3,
      episodes:[{season:1,number:'1',sources:{Direct:'https://media.test/a.webm'}},{season:1,number:'01',sources:{Embed:'<iframe src="https://media.test/player?a=1&amp;b=2"></iframe>'}},{season:1,number:2,sources:{Direct:'https://media.test/b.webm'}}],komiDetailsLoaded:true};
    // The editorial hero only selects curated IDs. Preserve id 1 for the
    // watch/source/progress checks and exercise the same hostile data in its lead.
    animeList=[watchFixture,{...watchFixture,id:window.KomiHeroDaily.first}];
    currentSlideIndex=0;
    catalogInitialLoadComplete=true;komiHomeCatalogReady=true;komiCatalogSearchReady=true;render();
   });
   await page.waitForFunction(()=>{
     const slide=document.querySelector('.hero-slide.active');
     return slide?.dataset.komiAnimeId===window.KomiHeroDaily.first &&
       slide.querySelector('.komi-hub-title-text')?.textContent.startsWith('Проверка аниме ');
   });
   assert.match(await page.locator('.hero-slide.active .komi-hub-title-text').textContent(), /<img data-komi-injected/);
   assert.equal(await page.locator('[data-komi-injected]').count(), 0);
   const quickTrigger=page.locator('#komiJourneyAccount');
   const quickDialog=page.locator('#komiQuickAccess');
   await quickTrigger.click();
   await quickDialog.waitFor();
   await quickDialog.locator('.stream-settings summary').click();
   const uiPolish = await page.evaluate(() => {
     const details = document.querySelector('#komiQuickAccess');
     const socials = [...document.querySelectorAll('.komi-public-footer .komi-obsidian-socials a')].map(link => {
       const rect = link.getBoundingClientRect();
       return { label: link.textContent.trim(), top: rect.top, left: rect.left, right: rect.right,
                width: link.offsetWidth, height: link.offsetHeight };
     });
     const desktop = document.querySelector('#komiSoundToggle');
     const initial = desktop.getAttribute('aria-pressed');
     desktop.click();
     const enabledSound = desktop.getAttribute('aria-pressed');
     const soundButtons = details.querySelectorAll('[data-komi-sound-toggle]').length;
     const stored = localStorage.getItem('komi.ui.sound.enabled');
     desktop.click();
     const restored = desktop.getAttribute('aria-pressed');
     return {socials, initial, enabledSound, soundButtons, stored, restored};
   });
   await quickDialog.getByRole('button',{name:'Закрыть',exact:true}).click();
   assert.deepEqual(uiPolish.socials.map(x=>x.label), ['TikTok', 'Telegram']);
   assert.ok(uiPolish.socials.every(x=>x.width >= 105 && x.height >= 44),
             'Social accounts must have separate, readable targets '+JSON.stringify(uiPolish));
   assert.ok(uiPolish.socials[1].top >= uiPolish.socials[0].top + uiPolish.socials[0].height + 2,
             'Telegram and TikTok must occupy separate rows without overlap');
   assert.equal(uiPolish.initial, 'false');
   assert.equal(uiPolish.enabledSound, 'true');
   assert.equal(uiPolish.soundButtons, 1);
   assert.equal(uiPolish.stored, 'on');
   assert.equal(uiPolish.restored, 'false');

   if (width === 1440) {
     await quickTrigger.click();
     await quickDialog.waitFor();
     const nicknameLayout = await page.evaluate(() => {
       const technical = 'google_307c6306cdcb490d908646046af07c61';
       const savedUser = currentUser;
       const savedProfile = userProfiles[technical];
       try {
         currentUser = {username:technical, authUserId:'nickname-browser-test'};
         userProfiles[technical] = {displayName:'НикKomi', avatar:''};
         renderHeaderUser();
         const label = document.querySelector('#userHeaderArea .komi-header-username');
         const logout = document.querySelector('#komiQuickAccess #accountExit > button');
         return {
           label:label?.textContent,
           title:label?.title,
           logout:logout?.textContent,
           logoutWhiteSpace:getComputedStyle(logout).whiteSpace,
           labelWhiteSpace:getComputedStyle(label).whiteSpace,
           internalIdExposed:document.querySelector('#userHeaderArea')?.textContent.includes(technical)
         };
       } finally {
         currentUser = savedUser;
         if (savedProfile === undefined) delete userProfiles[technical];
         else userProfiles[technical] = savedProfile;
         renderHeaderUser();
       }
     });
     await quickDialog.getByRole('button',{name:'Закрыть',exact:true}).click();
     assert.equal(nicknameLayout.label, 'НикKomi');
     assert.equal(nicknameLayout.title, 'НикKomi');
     assert.equal(nicknameLayout.logout, 'Выйти');
     assert.equal(nicknameLayout.logoutWhiteSpace, 'nowrap');
     assert.equal(nicknameLayout.labelWhiteSpace, 'nowrap');
     assert.equal(nicknameLayout.internalIdExposed, false);
   }



   await page.evaluate(()=>{
     localStorage.setItem('komi_source_1','Embed');
     return openWatchModal('1');
   });
   assert.equal(await page.locator('#komiAllowUnverifiedSource').count(),0);
   assert.equal(await page.locator('#komiWatchSourceSelect').inputValue(),'Direct');
   assert.equal(await page.locator('#watchModal .komi-watch-quick-actions > .komi-deck-more').count(),1,
     'Compact player must mount exactly one overflow menu');
   assert.equal(await page.locator('#watchModal .komi-deck-menu #komiPlayerRecovery').count(),0,
     'Source recovery must not be trapped in a collapsed menu');
   assert.match(await page.locator('.crunchy-hero-info').textContent(), /<img data-komi-injected/);
   assert.equal(await page.locator('[data-komi-injected]').count(), 0);
   const mono = await page.evaluate(() => ({
     primary:getComputedStyle(document.documentElement).getPropertyValue('--primary').trim().toLowerCase(),
     bodyColor:getComputedStyle(document.body).backgroundColor,
     link:[...document.querySelectorAll('link[rel="stylesheet"]')].some(el=>el.href.includes('/komi.production.css?v='))
   }));
   assert.ok(['#fff','#ffffff'].includes(mono.primary),'Komi monochrome accent must remain active');
   assert.ok(mono.link,'Global monochrome CSS must be loaded');
   const shell = await page.evaluate(() => {
     return {
       logo:document.querySelector('.komi-journey-brand img')?.getAttribute('src'),
       hasOverlay:!!document.querySelector('header.komi-hub-overlay'),
       hasSearch:!!document.querySelector('header.komi-hub-overlay #komiSearchTrigger[aria-controls="komiSearchPanel"]') &&
         !!document.querySelector('body > #komiSearchPanel #searchInput'),
       hasCommunity:!!document.querySelector('#komiTopFriends[aria-controls="komiFriendsDrawer"]')
     };
   });
   assert.equal(shell.logo,'/komi-obsidian-mark.svg');
   assert.ok(shell.hasOverlay && shell.hasSearch && shell.hasCommunity,'New hub shell must expose search and community controls');

   await page.waitForSelector('#animeVideoPlayer');
   assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).filter),'none',
     'The interface grayscale must not affect source video');
   // Measure healthy playback before deliberately inducing the recovery state.
   await page.waitForFunction(()=>document.querySelector('#animeVideoPlayer')?.readyState>=1);
   assert.equal(await page.locator('#komiPlayerRecovery').isVisible(),false);
   const playback = page.getByRole('group',{name:'Управление видео'});
   assert.equal(await playback.count(),1);
   assert.equal(await page.locator('#animeVideoPlayer').evaluate(video=>video.controls),false);
   const settings = playback.locator('details');
   await settings.locator('summary').focus();
   await page.keyboard.press('Space');
   assert.equal(await settings.getAttribute('open'),'');
   await page.keyboard.press('Escape');
   assert.equal(await settings.getAttribute('open'),null);
   await page.waitForFunction(() => {
     const episode = document.querySelector('#watchModal .komi-episode-number.active');
     return episode && getComputedStyle(episode,'::before').backgroundColor === 'rgb(250, 250, 250)';
   });
   const cinema = await page.evaluate(() => {
     const modal=document.getElementById('watchModalContent');
     const stage=document.querySelector('#watchModal .komi-watch-stage');
     const player=stage.querySelector('.player-wrapper').getBoundingClientRect();
     const dock=stage.querySelector(':scope > .komi-player-support');
      const supportHidden=getComputedStyle(dock).display==='none';
      const strip=supportHidden?stage.querySelector(':scope > .komi-watch-quick-actions'):dock;
      const support=strip.getBoundingClientRect();
     const heading=stage.querySelector(':scope > .komi-player-heading').getBoundingClientRect();
     const sidebarNode=stage.querySelector('.komi-watch-sidebar');
     const sidebar=sidebarNode.getBoundingClientRect();
     const episode=stage.querySelector('.komi-episode-number.active');
     const active=getComputedStyle(episode);
     const rect=modal.getBoundingClientRect();
     const radius=parseFloat(getComputedStyle(modal).borderTopLeftRadius);
     return { width:rect.width,height:rect.height,radius,stageDisplay:getComputedStyle(stage).display,
       supportHidden,supportWidth:support.width,supportHeight:support.height,
       supportGap:support.top-player.bottom,
       titleGap:player.top-heading.bottom,
       nextInDock:!!dock.querySelector('.komi-watch-navbtn.primary'),
       sidebarAfterControls:sidebar.top>=support.bottom,
       sidebarBesideVideo:sidebar.left>=player.right && Math.abs(sidebar.top-player.top)<3,
       sidebarPosition:[sidebar.left,sidebar.top], playerPosition:[player.right,player.top],
       current:episode.getAttribute('aria-current'),
       background:active.backgroundColor,
       inactiveBackground:getComputedStyle(stage.querySelector('.komi-episode-number:not(.active)')).backgroundColor,
       markerWidth:getComputedStyle(episode,'::before').width };
   });
   assert.ok(Math.abs(cinema.width-Math.min(width,1440))<=2,'Watch content fits the available width');
   assert.ok(cinema.height>cinema.supportHeight,'Document flow contains the playback controls');
   assert.ok(cinema.radius <= 1, 'Watch page has no outside rounded frame');
   assert.equal(cinema.stageDisplay,'grid');
   assert.equal(cinema.supportHidden,false,'The independent playback controls stay visible for native and external players');
    assert.ok(cinema.supportWidth>0 && cinema.supportHeight>0,'The active playback action strip must be visible');
    assert.ok(cinema.supportGap>=-2 && cinema.supportGap<=48,JSON.stringify(cinema));
   assert.equal(cinema.nextInDock,true,'Next must be in the playback strip');
   assert.ok(cinema.titleGap>=-2 && cinema.titleGap<=48,JSON.stringify(cinema));
   assert.ok(width>=768 ? cinema.sidebarBesideVideo : cinema.sidebarAfterControls,JSON.stringify(cinema));
   assert.equal(cinema.current,'true');
   assert.equal(cinema.markerWidth,'3px','Active episode has a thin white marker');
   assert.notEqual(cinema.background,cinema.inactiveBackground,'Active episode has a distinct surface');
   assert.equal(await page.locator('.komi-episode-number.active .komi-cinema-progress').count(),1);
   await page.waitForSelector(width<=767 ? '.komi-mobile-watch-episodes' : '.komi-cinema-lights');
   assert.equal(await page.locator('.komi-cinema-topbar,.komi-watch-rail').count(),0);
   assert.equal(await page.locator('header.komi-hub-overlay #komiSearchTrigger').isVisible(),true);
   assert.equal(await page.locator('header.komi-hub-overlay #notifDropdown').isVisible(),false,'Guest header must not expose private notices');
   assert.equal(await page.locator('.komi-v4-picker').isVisible(),false,
     'Only the compact support strip is visible outside fullscreen');
   for (const selector of ['#komiWatchPlayerSelect','.komi-filtered-track']) {
     assert.equal(await page.locator('.komi-two-row-source').locator(selector).isVisible(),true,
       'Player and voice selection are separate, reachable inline controls at every width');
   }
   const more=page.locator('.komi-watch-quick-actions .komi-deck-more > summary');
   await more.click();
   assert.equal(await page.getByRole('button',{name:'Видео не работает?',exact:true}).isVisible(),true,
     'Player help remains reachable from the overflow actions');
   await page.keyboard.press('Escape');
   assert.equal(await more.evaluate(el=>el===document.activeElement),true);
   assert.equal(await page.locator('.komi-native-hud').count(),1);
   assert.equal(await page.locator('.komi-cinema-bigplay').count(),1);
   assert.equal(await page.locator('#komiWatchPlayerSelect option').count(),2,'Native and iframe options belong to two distinct players');
   assert.equal(await page.locator('#komiWatchSourceSelect option').count(),2,'The common selector shows actual tracks across both players');
   assert.equal(await page.locator('.komi-quality-control select').isDisabled(),true,'A single-file native stream must not promise unavailable quality levels');
   const cinemaMode=page.getByRole('button',{name:'Режим кинотеатра',exact:true});
   assert.equal(await cinemaMode.getAttribute('aria-pressed'),'false');
   assert.equal(await page.locator('.komi-episodes-toggle').count(),0);
   await page.screenshot({path:path.join(output,`cinema-room-${width}.png`)});
   if (width <= 767) {
     await page.locator('.komi-mobile-watch-episodes').click();
     await page.locator('#komiMobileSheet.is-open .komi-watch-sidebar').waitFor();
     assert.equal(await page.locator('#komiMobileSheetTitle').textContent(),'Список серий');
   } else {
     await cinemaMode.click();
     assert.equal(await cinemaMode.getAttribute('aria-pressed'),'true');
     assert.equal(await page.locator('#watchModal').evaluate(el=>el.classList.contains('komi-episodes-collapsed')),true);
     assert.equal(await page.locator('.komi-watch-sidebar').getAttribute('aria-hidden'),null,
       'Cinema mode must keep episodes reachable instead of hiding them from accessibility tools');
     await cinemaMode.click();
     assert.equal(await cinemaMode.getAttribute('aria-pressed'),'false');
   }
   const episodeSidebar=page.locator('#watchModal .komi-watch-sidebar');
   const episodeGrid=episodeSidebar.locator('.komi-episode-number-grid');
   const firstEpisode=episodeGrid.locator('button[data-episode-number="1"]');
   const secondEpisode=episodeGrid.locator('button[data-episode-number="2"]');
   const episodeSearch=episodeSidebar.getByRole('searchbox',{name:'Найти серию по номеру',exact:true});
   const view = episodeSidebar.locator('.komi-episode-view-toggle');
   assert.equal(await view.count(),1);
   assert.equal(await episodeGrid.locator('.komi-episode-thumb').count(),2);
   assert.equal(await firstEpisode.count(),1);
   assert.equal(await secondEpisode.count(),1);
   // Row labels include current/preview state; identity belongs to the actual
   // sidebar grid, not another page control whose accessible name is "Серия 1".
   await episodeSearch.fill('2');
   assert.equal(await firstEpisode.evaluate(button=>button.hidden),true);
   assert.equal(await firstEpisode.isVisible(),false);
   assert.equal(await secondEpisode.isVisible(),true,'Filtering must retain the matching episode');
   await episodeSidebar.getByRole('button',{name:'Очистить поиск серии',exact:true}).click();
   assert.equal(await episodeSearch.inputValue(),'');
   assert.equal(await firstEpisode.evaluate(button=>button.hidden),false);
   assert.equal(await firstEpisode.isVisible(),true);
   assert.equal(await secondEpisode.isVisible(),true,'Clearing must restore the full episode list');
   await view.getByRole('button',{name:'Показать серии списком'}).click();
   assert.equal(await page.locator('.komi-episode-number-grid.komi-episode-list').count(),1);
   await view.getByRole('button',{name:'Показать серии сеткой'}).click();
   assert.equal(await page.locator('.komi-episode-number-grid.komi-episode-list').count(),0);
   await view.getByRole('button',{name:'Показать серии списком'}).click();
   await page.screenshot({path:path.join(output,`cinema-watch-${width}.png`)});

   const state=await page.evaluate(async ()=>{
    currentUser={username:'test_viewer'};
    saveKomiEpisode('1',1,1,42,100);
    await openWatchModal('1');
    const video=document.getElementById('animeVideoPlayer');
    video.dataset.owner='test_viewer';
    Object.defineProperty(video,'error',{configurable:true,value:null});
    Object.defineProperty(video,'duration',{configurable:true,value:100});
    Object.defineProperty(video,'currentTime',{configurable:true,writable:true,value:42});
    video.dispatchEvent(new Event('loadedmetadata'));
    saveProgress('1',video,true);
    video.currentTime=0;
    video.dispatchEvent(new Event('error'));
    window.komiFailedTestVideo=video;
    return getKomiProgress('1');
   });
   assert.equal(state.time,42);assert.equal(state.duration,100);
   assert.equal(state.index,1,'Progress on the old second row still belongs to the combined first episode');
   await page.locator('#komiPlayerRecovery').getByText(
     'Не удалось загрузить серию',{exact:true}).waitFor();
   assert.equal(await playback.getByRole('slider',{name:'Позиция видео'}).isDisabled(),true);
   const recoveryLayout = await page.evaluate(()=>{
     const recovery=document.querySelector('#komiPlayerRecovery').getBoundingClientRect();
     const actions=document.querySelector('.komi-watch-quick-actions').getBoundingClientRect();
     return {recoveryTop:recovery.top,actionsBottom:actions.bottom};
   });
   assert.ok(recoveryLayout.recoveryTop<recoveryLayout.actionsBottom,JSON.stringify(recoveryLayout));
   await page.locator('#komiPlayerRecovery').getByRole('button',{name:'Повторить',exact:true}).click();
   await page.waitForFunction(()=>!window.komiFailedTestVideo.isConnected && !!document.getElementById('animeVideoPlayer'));
   assert.equal(await page.locator('#komiWatchSourceSelect').inputValue(),'Direct');
   assert.equal(await page.evaluate(()=>getKomiProgress('1').time),42);
   await page.evaluate(()=>document.getElementById('animeVideoPlayer').dispatchEvent(new Event('error')));
   await page.locator('#komiPlayerRecovery').getByRole('button',{name:'Сменить озвучку',exact:true}).click();
   const providerFrame = page.locator('#watchModal .player-wrapper iframe');
   await providerFrame.waitFor();
   assert.equal(await playback.count(),0);
   assert.equal(await providerFrame.getAttribute('src'),'https://media.test/player?a=1&b=2');
   assert.doesNotMatch(await providerFrame.getAttribute('sandbox'),/allow-popups|allow-top-navigation/);
   const provider = providerFrame.contentFrame();
   const providerStart = provider.getByRole('button',{name:'Запустить видео'});
   await providerFrame.scrollIntoViewIfNeeded();
   assert.equal(await providerStart.evaluate(button=>typeof button.onclick),'function');
   await providerStart.click();
   await provider.getByRole('button',{name:'Видео запущено'}).waitFor();
   assert.equal(await page.locator('#komiPlayerRecovery').isVisible(),false,
     'A healthy external player must not inherit the failed native source recovery state');
   await page.locator('#watchModal .komi-watch-quick-actions .komi-deck-more > summary').click();
   const playerHelp = page.locator('#watchModal').getByRole('button',{name:'Видео не работает?',exact:true});
   await playerHelp.click();
   assert.equal(await page.locator('#komiPlayerHelp').getAttribute('aria-expanded'),'true');
   assert.equal(await page.locator('#komiPlayerRecovery').isVisible(),true);
   const providerLink = page.locator('#komiPlayerRecovery').getByRole('link',{name:'Открыть у провайдера',exact:false});
   assert.equal(await providerLink.count(),0,'Recovery must not link out to the provider site');
   assert.equal(await page.locator('.komi-watch-provider-access a').count(),0,'Ad warning contains no external link');
   assert.equal(await page.evaluate(()=>getKomiProgress('1').duration),100);
   assert.equal(await page.evaluate(()=>getKomiProgress('1').time),42);
   assert.equal(await page.evaluate(()=>localStorage.getItem('komi_source_1')),'Embed');
   assert.equal(await page.evaluate(()=>window.komiActiveSeason),1);
   assert.equal(await page.evaluate(()=>window.komiActiveEpisode),0);
   await page.evaluate(()=>delete window.komiFailedTestVideo);
   await page.evaluate(()=>closeWatchModal());
   const viewBeforeQuickSearch=await page.evaluate(()=>currentView);
   await page.locator('#komiSearchTrigger').click();
   await page.locator('#searchInput').fill('Проверка');
   await page.locator('#searchDropdown.active .komi-search-view-all').waitFor();
   assert.equal(await page.evaluate(()=>currentView),viewBeforeQuickSearch,
     'Quick search must not remount catalog/hero while typing');
   await page.locator('#searchDropdown.active .komi-search-view-all').press('Enter');
   await page.waitForSelector('#komiCatalogGrid .komi-catalog-card');
   await page.evaluate(()=>openAuthModal('register'));
   await page.evaluate(()=>switchAuthTab('login'));
   assert.equal(await page.locator('#loginFormContainer').isVisible(),true);
   await page.evaluate(()=>closeAuthModal());
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
   // Close during an outstanding detail request must not resurrect the modal.
   const race=await page.evaluate(async()=>{
    const original=ensureKomiAnimeDetails;let release;
    animeList[0].komiDetailsLoaded=false;
    ensureKomiAnimeDetails=()=>new Promise(resolve=>{release=resolve;});
    const pending=openWatchModal('1');closeWatchModal();release();await pending;
    ensureKomiAnimeDetails=original;
    return document.getElementById('watchModal').classList.contains('active');
   });assert.equal(race,false);
   if (width === 1440) {
     const random=await page.evaluate(async()=>{
       const catalogBefore=animeList;
       const originalOpen=openWatchModal;
       let opened=null;
       animeList=[
         {id:'not-playable',title:'Аниме без серий',poster:'https://media.test/not-playable.jpg',episodeCount:0,episodes:[]},
         {id:'posterless-title',title:'Аниме без постера',poster:null,episodeCount:12}
       ];
       openWatchModal=id=>{opened=String(id);};
       randomAnimeWithAnimation();
       await new Promise(resolve=>setTimeout(resolve,4800));
       const shown=document.getElementById('rouletteTitle').textContent;
       const source=document.getElementById('rouletteImage').getAttribute('src');
       animeList=catalogBefore;openWatchModal=originalOpen;
       return {opened,shown,source};
     });
     assert.equal(random.opened,'posterless-title','Random anime must include playable entries without posters, but exclude zero-episode entries');
     assert.equal(random.shown,'Аниме без постера');
     assert.ok(random.source.includes('anime-artwork.svg'),'When artwork providers fail, use neutral placeholder');
     assert.ok(!/not-playable/.test(random.opened));
   }
   if(width===1440) {
     const noPlayable = await page.evaluate(async()=>{
       const oldList=animeList;
       animeList=[{id:'empty-anime',title:'Нет серий',episodeCount:0,episodes:[]}];
       randomAnimeWithAnimation();
       const status=document.getElementById('rouletteTitle').textContent;
       const active=document.getElementById('randomRouletteModal').classList.contains('active');
       const retryVisible=!document.getElementById('rouletteRetry').hidden;
       animeList=oldList;
       return {status,active,retryVisible};
     });
     assert.ok(noPlayable.status.includes('нет аниме с доступными сериями'));
     assert.equal(noPlayable.active,true);
     assert.equal(noPlayable.retryVisible,true,'Random picker should offer a retry on no playable anime');
     const close=await page.evaluate(()=>{
       const before=komiRouletteRun;
       closeKomiRoulette();
       return {closed:!document.getElementById('randomRouletteModal').classList.contains('active'),runAdvanced:komiRouletteRun>before};
     });
     assert.equal(close.closed,true,'Random picker close must work without waiting for timer');
     assert.equal(close.runAdvanced,true,'Closing must invalidate earlier roulette callbacks');
   }
   if (width === 1440) {
     const presence=await page.evaluate(async()=>{
       const priorClient=_supabase, priorUser=currentUser;
       presenceRequestInFlight=false;
       currentUser=null;
       _supabase={
         rpc:()=>({abortSignal:signal=>new Promise(resolve=>{
           if(signal.aborted)resolve({error:{message:'Request cancelled'}});
           else signal.addEventListener('abort',()=>resolve({error:{message:'Request cancelled'}}),{once:true});
         })})
       };
       const status=document.getElementById('onlineCountText');
       status.textContent='Аккаунтов онлайн: проверяем…';
       try {
         await updateOnlinePresence();
         return {label:status.textContent,hidden:status.closest('.online-counter').hidden,inFlight:presenceRequestInFlight};
       } finally {
         _supabase=priorClient;
         currentUser=priorUser;
       }
     });
     assert.equal(presence.label,'','Hung online request must clear the loading label');
     assert.equal(presence.hidden,true,'Hung online request must hide the counter');
     assert.equal(presence.inFlight,false,'Timed-out online request must release the lock');
   }
   await page.screenshot({path:path.join(output,`regression-${width}.png`),fullPage:true});
   assert.deepEqual(errors,[]);console.log('PASS browser',width,'progress/source/search/auth/close race/overflow');await page.close();
  }
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
