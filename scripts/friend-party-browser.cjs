const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.KOMI_TEST_URL||'http://127.0.0.1:8765/';

(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
  try {
    for (const width of [390,1280]) {
      const focusPage=await browser.newPage({viewport:{width,height:850}});
      try {
        await focusPage.route('https://**/*',route=>route.fulfill({status:200,contentType:'application/json',body:'{}'}));
        await focusPage.goto(base,{waitUntil:'domcontentloaded'});
        await focusPage.waitForFunction(()=>typeof openFriendsDrawer==='function');
        await focusPage.evaluate(()=>{
          currentUser={username:'focusFixture',authUserId:'00000000-0000-4000-8000-000000000001'};
          openFriendsDrawer();
        });
        const search=focusPage.getByRole('searchbox',{name:'Поиск по нику'});
        const close=focusPage.locator('#komiFriendsDrawer .komi-friends-close');
        await close.focus();
        await focusPage.keyboard.press('Tab');
        assert.equal(await search.evaluate(el=>el===document.activeElement),true);
        assert.equal(await search.evaluate(el=>getComputedStyle(el).outlineStyle),'none',
          'The search input must not draw a second rectangular focus ring');
        const outerBorder=()=>search.evaluate(el=>getComputedStyle(el.parentElement).borderColor);
        const focusedBorder=await outerBorder();
        await search.fill('коми');
        assert.equal(await search.inputValue(),'коми');
        await close.focus();
        assert.notEqual(await outerBorder(),focusedBorder,'The outer field still indicates keyboard focus');
      } finally {await focusPage.close();}
    }
    const page=await browser.newPage({viewport:{width:390,height:820}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/__komi_friend_party_fixture__',route=>route.fulfill({
      status:200,contentType:'text/html; charset=utf-8',
      body:`<!doctype html><html lang="ru"><head><meta charset="utf-8"></head><body>
        <aside id="komiFriendsDrawer" class="open">
          <section id="komiFriendRoomsSection" hidden>
            <button type="button" id="komiFriendRoomsRefresh">Обновить</button>
            <div id="komiFriendRoomsList"></div>
          </section>
        </aside>
        <script>
          window.currentUser={authUserId:'a1111111-1111-4111-8111-111111111111'};
          window.protectedFriendList={owner:currentUser.authUserId,
            idsByName:new Map([['Друг', 'b2222222-2222-4222-8222-222222222222']])};
          window.animeList=[{id:'42',title:'<img src=x onerror=alert(1)>'}];
          window.partyCall=async()=>[
            {id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
             host:'b2222222-2222-4222-8222-222222222222',anime_id:'42',episode:4},
            {id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
             host:'e3333333-3333-4333-8333-333333333333',anime_id:'42',episode:1}
          ];
          window.closeFriendsDrawer=()=>document.getElementById('komiFriendsDrawer').classList.remove('open');
          window.joinWatchPartyRoom=id=>{window.__joinedRoom=id};
        </script>
        <script src="/friend-party.js"></script>
      </body></html>`
    }));
    await page.goto(new URL('/__komi_friend_party_fixture__',base).href,{waitUntil:'load'});
    await page.evaluate(()=>KomiFriendRooms.refresh());
    const section=page.locator('#komiFriendRoomsSection');
    assert.equal(await section.isVisible(),true);
    assert.equal(await page.locator('.komi-friend-room-row').count(),1);
    assert.equal(await page.locator('.komi-friend-room-description strong').innerText(),'Друг');
    assert.equal(await page.locator('.komi-friend-room-description small').innerText(),'<img src=x onerror=alert(1)> · Серия 5');
    assert.equal(await section.locator('img').count(),0,'Untrusted anime title must not become HTML');
    await page.getByRole('button',{name:'Присоединиться к комнате Друг'}).click();
    assert.equal(await page.evaluate(()=>window.__joinedRoom),'cccccccc-cccc-4ccc-8ccc-cccccccccccc');
    assert.equal(await page.locator('#komiFriendsDrawer').evaluate(el=>el.classList.contains('open')),false);
    await page.evaluate(()=>{
      window.currentUser=null;
      document.getElementById('komiFriendsDrawer').classList.add('open');
      KomiFriendRooms.refresh();
    });
    await page.waitForFunction(()=>document.getElementById('komiFriendRoomsSection').hidden);
    assert.deepEqual(errors,[]);
    console.log('PASS joinable friend rooms: verified host only, escaped metadata, one-click join and sign-out cleanup');
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
