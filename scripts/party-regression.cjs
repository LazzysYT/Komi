const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const output=path.join(__dirname,'../browser-test-results');fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
 let state={id:'test-room',host:'host',anime_id:'1',name:'Тест комнаты',episode:0,source:'Direct',position:0,playing:false,messages:[],changed_at:new Date().toISOString()};
 let roomCreates=0;
 let failNextChat=false;
 let holdHostSnapshot=false,releaseHostSnapshot=null,markHostSnapshotHeld=null;
 let markChatAckHeld, releaseChatAck;
 let viewerReads=0;
 const pages=[];
 try {
  for(const owner of ['host','viewer']) {
   const page=await browser.newPage();pages.push(page);
   await page.route('https://**/*',route=>{
    const url=new URL(route.request().url());
    // Media events are supplied by the fixture below. Leave the fake MP4
    // request pending so the browser cannot emit a decoder error from JSON.
    if(url.hostname==='media.test'&&url.pathname.endsWith('.mp4')) return;
    return route.fulfill({status:200,contentType:'application/json',body:'{}'});
   });
   await page.exposeFunction('testPartyRpc',async(action,args)=>{
    if(owner==='host'&&holdHostSnapshot&&['read','heartbeat'].includes(action)){
     holdHostSnapshot=false;
     const old={...structuredClone(state),server_now:new Date().toISOString()};
     await new Promise(resolve=>{releaseHostSnapshot=resolve;markHostSnapshotHeld?.();});
     releaseHostSnapshot=null;
     return old;
    }
    if(action==='list') return [];
    if(action==='read' && owner==='viewer') viewerReads++;
    if(action==='create') {
     roomCreates++;
     Object.assign(state,{name:args.name,anime_id:args.animeId,episode:args.episode,source:args.source,position:0,playing:false});
    }
    if(action==='state') {assert.equal(owner,'host');Object.assign(state,args,{changed_at:new Date().toISOString()});}
    if(action==='invite') state.invited = args.username;
    if(action==='chat' || action==='paid-reaction') {
      if(failNextChat){failNextChat=false;throw Error('fixture connection loss');}
      state.messages.push(action==='chat'?{author:owner,text:args.message}:
        {author:owner,text:'💫 Тест',kind:'reaction',event_id:'test-reaction'});
      if(state.messages.length>50)state.messages.shift();
      if(owner==='host' && args.message?.startsWith('Задержанный ответ ')){
       const committed=structuredClone(state);
       await new Promise(resolve=>{releaseChatAck=resolve;markChatAckHeld();});
       return committed;
      }
    }
    if(action==='close') return null;
    return {...state,server_now:new Date().toISOString()};
   });
   await page.goto(process.env.KOMI_TEST_URL||'http://127.0.0.1:8765');
   await page.waitForFunction(()=>typeof enterParty==='function');
   await page.evaluate(async({owner,state})=>{
    currentUser={authUserId:owner,username:owner};
    animeList=[{id:'1',title:'Тест',komiDetailsLoaded:true,episodes:[{season:1,number:1,sources:{Embed:'<iframe src="https://media.test/player?a=1&amp;b=2"></iframe>',Direct:'https://media.test/a.mp4'}},{season:2,number:7,sources:{Direct:'https://media.test/b.mp4'}}]}];
    _supabase={
      rpc:async(name,{action,args})=>({data:name==='komi_premium_store'?{owned:['test-pack']}:
        await window.testPartyRpc(name==='komi_shop_reaction'?'paid-reaction':action,args||{})}),
      from:table=>({select:()=>table==='komi_friendships'
        ? Promise.resolve({data:[{user_a:'host',user_b:'friend-id'}],error:null})
        : {in:()=>Promise.resolve({data:[{user_id:'friend-id',username:'friend_test',display_name:'Тестовый друг',avatar_url:null}],error:null})}})
    };
    window.KomiShopCatalog={items:[{id:'test-pack',type:'reaction',label:'Тестовый набор',
      reactions:[{id:'test-reaction',emoji:'💫',label:'Тест'}]}]};
    await enterParty(state);
    const video=document.getElementById('partyVideoElement');
    Object.defineProperty(video,'readyState',{configurable:true,value:4});
    Object.defineProperty(video,'duration',{configurable:true,value:300});
    Object.defineProperty(video,'currentTime',{configurable:true,writable:true,value:0});
    // Deterministic media controls: this checks synchronization without depending
    // on a remote video CDN or browser autoplay permissions.
    Object.defineProperty(video,'paused',{configurable:true,writable:true,value:true});
    video.play=async()=>{video.paused=false;};
    video.pause=()=>{video.paused=true;};
    video.dispatchEvent(new Event('loadedmetadata'));
   },{owner,state:{...state,server_now:new Date().toISOString()}});
  }
  await pages[0].locator('.komi-party-friend-invite').waitFor({timeout:8000});
  assert.equal(await pages[0].locator('.komi-party-friend-row').count(),1);
  await pages[0].locator('.komi-party-friend-invite').click();
  assert.equal(state.invited,'friend_test');
  assert.equal(await pages[0].locator('.komi-party-friend-invite').innerText(),'Приглашён');
  const hostPage=pages[0];
  // Native playback must rank ahead of an iframe even when that iframe is
  // listed first in the catalog.
  for(const page of pages) {
    const options=await page.evaluate(()=>partyOptions(animeList[0]).map(item=>({
      source:item.source,synchronized:item.synchronized,kind:item.kind
    })));
    assert.equal(options[0].source,'Direct');
    assert.equal(options[0].synchronized,true);
    assert.equal(options[1].source,'Embed');
    assert.equal(options[1].synchronized,false);
    assert.equal(await page.locator('#partySyncMode').getAttribute('data-mode'),'full');
  }
  const cinema=await hostPage.evaluate(()=>{
    const modal=document.getElementById('watchPartyModalContent');
    const chat=document.getElementById('partyChatBox');
    const bounds=modal.getBoundingClientRect(), chatBox=chat.getBoundingClientRect();
    return {active:document.getElementById('watchPartyModal').classList.contains('komi-party-room-active'),
      width:bounds.width,height:bounds.height,radius:parseFloat(getComputedStyle(modal).borderTopLeftRadius),
      chatWidth:chatBox.width,chatRadius:parseFloat(getComputedStyle(chat).borderTopLeftRadius)};
  });
  assert.equal(cinema.active,true);
  assert.ok(cinema.width>1100 && cinema.height>630,'Party should occupy almost the full desktop window');
  assert.ok(cinema.radius>=15 && cinema.chatRadius>=12,'Party panels should be rounded');
  assert.ok(cinema.chatWidth>=280,'Desktop chat should be a visible side panel');
  await hostPage.locator('#watchPartyModalContent').evaluate(x=>x.scrollTop=0);
  await hostPage.screenshot({path:path.join(output,'cinema-party-desktop.png')});
  await hostPage.locator('.komi-party-fullscreen-btn').click();
  assert.equal(await hostPage.locator('#watchPartyModal').evaluate(el=>el.classList.contains('komi-party-fullscreen')),true);
  await hostPage.locator('.komi-party-fullscreen-btn').click();
  await hostPage.setViewportSize({width:390,height:844});
  const mobile=await hostPage.evaluate(()=>{
    const modal=document.getElementById('watchPartyModalContent').getBoundingClientRect();
    const layout=getComputedStyle(document.querySelector('.komi-party-room-layout')).gridTemplateColumns;
    return {width:modal.width,height:modal.height,layout,scrollWidth:document.documentElement.scrollWidth};
  });
  assert.ok(mobile.width>=375 && mobile.height>=820,'Party should use mobile viewport');
  assert.ok(mobile.scrollWidth<=392,'Party should not overflow mobile horizontally');
  await hostPage.screenshot({path:path.join(output,'cinema-party-mobile.png')});
  await hostPage.setViewportSize({width:1280,height:720});
  const previousViewerReads=viewerReads;
  await pages[1].waitForFunction(()=>document.querySelector('#partySyncBadge')?.dataset.live==='true');
  await pages[0].evaluate(()=>{const video=document.getElementById('partyVideoElement');video.currentTime=85;video.dispatchEvent(new Event('seeked'));});
  await pages[1].waitForFunction(()=>Math.abs(document.getElementById('partyVideoElement').currentTime-85)<0.2);
  assert.equal(state.position,85);
  assert.ok(viewerReads>previousViewerReads,'The guest received the seek through a new room read');
  // A host play/pause transition must reach the other browser.
  await pages[0].evaluate(()=>{
    const video=document.getElementById('partyVideoElement');
    video.paused=false;
    video.dispatchEvent(new Event('playing'));
  });
  await pages[1].waitForFunction(()=>!document.getElementById('partyVideoElement').paused,{timeout:10000});
  assert.equal(state.playing,true,'Host playing state must reach server');
  await pages[0].evaluate(()=>{
    const video=document.getElementById('partyVideoElement');
    video.paused=true;
    video.dispatchEvent(new Event('pause'));
  });
  await pages[1].waitForFunction(()=>document.getElementById('partyVideoElement').paused,{timeout:10000});
  assert.equal(state.playing,false,'Host pause state must reach server');
  // A backgrounded guest should catch up as soon as the tab becomes visible.
  // Use a real visibilitychange listener, not a synthetic room RPC.
  await pages[1].waitForTimeout(250);
  const readsBeforeResume=viewerReads;
  await pages[1].evaluate(()=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:false});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await pages[1].waitForTimeout(200);
  assert.ok(viewerReads>readsBeforeResume,
    'Resuming a background room must immediately request fresh server state');
  // Hold a read completed before the send so the stale response cannot replace the fresh chat.
  holdHostSnapshot=true;
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('No held read')),10000);markHostSnapshotHeld=()=>{clearTimeout(timer);resolve();};});
  // Both sides can send chat messages, but untrusted text must stay inert.
  await pages[0].locator('#partyChat textarea').fill('Сообщение ведущего');
  await pages[0].evaluate(()=>{
    const form=document.getElementById('partyChat');
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  });
  await pages[1].locator('#partyChatBox').getByText('Сообщение ведущего').waitFor({timeout:10000});
  await hostPage.locator('#partyChatBox').getByText('Сообщение ведущего',{exact:true}).waitFor();
  releaseHostSnapshot();
  await hostPage.waitForTimeout(180);
  assert.equal(await hostPage.locator('#partyChatBox').getByText('Сообщение ведущего',{exact:true}).isVisible(),true);
  await pages[1].locator('#partyChat textarea').fill('Тест <img src=x onerror=alert(1)>');
  await pages[1].locator('#partyChat button').click();
  await pages[0].locator('#partyChatBox').getByText('Тест <img src=x onerror=alert(1)>').waitFor({timeout:10000});
  assert.equal(await pages[0].locator('#partyChatBox img').count(),0,'Chat must not turn message text into HTML');
  assert.equal(state.messages.length,2,'Both messages must reach the server');
  const composer=hostPage.locator('#partyChat textarea');
  await composer.fill('Первая строка');
  await composer.press('Shift+Enter');
  await composer.press('End');
  await composer.type('Вторая строка');
  assert.equal(await composer.inputValue(),'Первая строка\nВторая строка');
  assert.equal(state.messages.length,2,'Shift+Enter does not submit');
  failNextChat=true;
  await composer.press('Enter');
  await hostPage.locator('#partyChatStatus').getByText('Не удалось отправить.',{exact:false}).waitFor();
  assert.equal(await composer.inputValue(),'Первая строка\nВторая строка','Failed sends preserve the draft');
  await composer.press('Enter');
  await hostPage.waitForFunction(()=>!document.querySelector('#partyChat textarea').value);
  assert.equal(state.messages.length,3,'Retry sends the draft once');
  for(let i=3;i<50;i++)state.messages.push({author:i%2?'host':'viewer',text:'Сообщение '+i});
  const stream=hostPage.locator('#partyChatBox');
  await stream.getByText('Сообщение 49',{exact:true}).waitFor();
  await stream.evaluate(el=>{el.scrollTop=40;});
  state.messages.shift();
  state.messages.push({author:'viewer',text:'Сообщение 50'});
  await hostPage.getByRole('button',{name:'К новым сообщениям ↓'}).waitFor();
  assert.ok(await stream.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop>36),'New posts do not pull the reader to the bottom');
  await hostPage.getByRole('button',{name:'К новым сообщениям ↓'}).click();
  assert.ok(await stream.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<3));
  assert.equal(await stream.locator('.komi-party-chat-message').count(),50);
  for(const [i,[name,reaction]] of [['Класс','🔥'],['💫 Тест','💫 Тест']].entries()){
    const delayedText='Задержанный ответ '+i;
    const held=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('No delayed chat acknowledgement for '+delayedText)),8000);
      markChatAckHeld=()=>{clearTimeout(timer);resolve();};
    });
    await composer.fill(delayedText);
    await composer.press('Enter');
    await held;
    const reactionButton=hostPage.getByRole('button',{name,exact:true});
    await reactionButton.click();
    await hostPage.waitForFunction(label=>Array.from(document.querySelectorAll('.party-react-btn'))
      .some(button=>button.textContent===label && !button.disabled),reaction);
    await pages[1].locator('#partyChatBox').getByText(reaction,{exact:true}).waitFor();
    assert.equal(await stream.getByText(reaction,{exact:true}).count(),0,
      'Overlapping acknowledgements must not redraw the chat before reconciliation');
    releaseChatAck();
    await stream.getByText(delayedText,{exact:true}).waitFor();
    await stream.getByText(reaction,{exact:true}).waitFor();
    assert.equal(await composer.inputValue(),'','Successful background confirmation still clears the draft');
  }
  await hostPage.locator('#watchPartyModalContent').evaluate(el=>{el.scrollTop=0;});
  await hostPage.screenshot({path:path.join(output,'cinema-party-chat-desktop.png')});
  await hostPage.setViewportSize({width:320,height:720});
  await composer.scrollIntoViewIfNeeded();
  const composerSize=await composer.evaluate(x=>({left:x.getBoundingClientRect().left,right:x.getBoundingClientRect().right,w:innerWidth,
    sendRight:x.form.querySelector('button').getBoundingClientRect().right}));
  assert.ok(composerSize.left>=0&&composerSize.sendRight<=composerSize.w,JSON.stringify(composerSize));
  await hostPage.screenshot({path:path.join(output,'cinema-party-chat-mobile.png')});
  await hostPage.setViewportSize({width:1280,height:720});
  await pages[0].selectOption('#partyDubbing','1');
  await pages[1].waitForFunction(()=>document.getElementById('partyEmbedElement').getAttribute('src')==='https://media.test/player?a=1&b=2');
  assert.equal(state.source,'Embed');assert.equal(state.position,0);
  for(const page of pages) {
    assert.equal(await page.locator('#partySyncMode').getAttribute('data-mode'),'limited');
    assert.match(await page.locator('#partySyncMode').innerText(),/не синхронизируются/);
  }
  await pages[0].selectOption('#partyDubbing','0');
  await pages[1].waitForFunction(()=>document.getElementById('partyEmbedElement').getAttribute('src')===null);
  for(const page of pages) assert.equal(await page.locator('#partySyncMode').getAttribute('data-mode'),'full');
  await pages[0].selectOption('#partyEpisode','1');
  await pages[0].waitForFunction(()=>document.getElementById('partyDubbing').options.length===1);
  assert.equal(await pages[0].locator('#partyDubbing option:checked').innerText(),'Direct');
  assert.match(await pages[0].locator('#partyEpisode option:checked').innerText(),/Сезон 2 · Серия 7/);
  await pages[1].waitForFunction(()=>document.getElementById('partyVideoElement').getAttribute('src')==='https://media.test/b.mp4');
  assert.equal(state.episode,1);
  for(const page of pages) await page.evaluate(()=>leaveWatchPartyRoom());
  const readsAfterLeave=viewerReads;
  await pages[1].evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await pages[1].waitForTimeout(180);
  assert.equal(viewerReads,readsAfterLeave,
    'Foreground listener must be removed when the participant leaves');
  // Browsers can dispatch a valid submit event without a submitter (for example,
  // Enter or requestSubmit). A duplicate event while the create RPC is pending
  // must not create a second room.
  const submitErrors=[];
  hostPage.on('pageerror',error=>submitErrors.push(error.message));
  await hostPage.evaluate(()=>openWatchPartyHub());
  await hostPage.locator('#partyCreateForm').waitFor({timeout:8000});
  const createButton=hostPage.getByRole('button',{name:'Создать комнату',exact:true});
  async function assertPartyPalette() {
    assert.equal(await createButton.isEnabled(),true);
    // Re-enabling the submit button starts a color transition. Wait until the
    // computed palette has settled before comparing it with its CSS tokens.
    await hostPage.waitForFunction(() => {
      const button=document.querySelector('#partyCreateForm button[type="submit"]');
      const form=document.getElementById('partyCreateForm');
      const container=document.getElementById('watchPartyModalContent');
      if(!button || !form || !container || button.disabled) return false;
      const resolve=(node,token)=>{
        const probe=document.createElement('span');
        probe.style.color=getComputedStyle(node).getPropertyValue(token).trim();
        document.body.append(probe);
        try{return getComputedStyle(probe).color;}
        finally{probe.remove();}
      };
      const buttonStyle=getComputedStyle(button);
      const formStyle=getComputedStyle(form);
      return buttonStyle.backgroundColor===resolve(button,'--komi-mono-text')
        && buttonStyle.color===resolve(button,'--komi-mono-bg')
        && formStyle.backgroundColor===resolve(form,'--komi-mono-control')
        && getComputedStyle(container).backgroundColor===resolve(container,'--komi-mono-raised');
    }, undefined, { timeout: 3000 });
    const paint=await createButton.evaluate(button=>{
      const read=(node,field)=>field.startsWith("--")?getComputedStyle(node).getPropertyValue(field):getComputedStyle(node)[field];
      const container=document.getElementById('watchPartyModalContent');
      const form=document.getElementById('partyCreateForm');
      const list=document.querySelector('.komi-party-lobby-grid > section');
      return { action:read(button,'backgroundColor'), ink:read(button,'color'),
        surface:read(container,'backgroundColor'), card:read(form,'backgroundColor'),
        expectedAction:read(button,'--komi-mono-text').trim(),
        expectedInk:read(button,'--komi-mono-bg').trim(),
        expectedCard:read(form,'--komi-mono-control').trim(),
        expectedSurface:read(container,'--komi-mono-raised').trim(),
        aligned:Math.abs(form.getBoundingClientRect().top-list.getBoundingClientRect().top)<1,
        wide:window.innerWidth>600 };
    });
    const expected = await hostPage.evaluate(colors=>{
      const probe=document.createElement('span');
      document.body.append(probe);
      try {return colors.map(color=>{probe.style.color=color;return getComputedStyle(probe).color;});}
      finally {probe.remove();}
    },[paint.expectedAction,paint.expectedInk,paint.expectedCard,paint.expectedSurface]);
    assert.deepEqual([paint.action,paint.ink,paint.card,paint.surface],expected);
    const palette = [paint.action,paint.ink,paint.card,paint.surface].map(value=>
      value.match(/^rgb\((\d+), (\d+), (\d+)\)$/)?.slice(1).map(Number));
    assert.ok(palette.every(rgb=>rgb && Math.max(...rgb)-Math.min(...rgb)<=12), 'Lobby and CTA stay monochrome');
    const luminance = rgb=>rgb.map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4)
      .reduce((sum,n,index)=>sum+n*[.2126,.7152,.0722][index],0);
    assert.ok((luminance(palette[0])+.05)/(luminance(palette[1])+.05)>=4.5, 'CTA keeps accessible text contrast');
    if(paint.wide) assert.ok(paint.aligned,'The two lobby panels start in the same row');
  }
  assert.ok(await hostPage.getByText('Как работает синхронизация',{exact:true}).isVisible());
  await hostPage.locator('#partyAnimeSearch').fill('несуществующее');
  assert.equal(await hostPage.getByRole('button',{name:'Создать комнату',exact:true}).isEnabled(),false);
  assert.equal(await hostPage.locator('#partyAnimePick').isEnabled(),false);
  // Disabled state is immediate, but its background transition can still be
  // painting the enabled color in this frame. Sample the settled surface.
  await hostPage.waitForFunction(()=>{
    const button=document.querySelector('#partyCreateForm button[type="submit"]');
    if(!button?.disabled)return false;
    const style=getComputedStyle(button);
    const probe=document.createElement('span');
    probe.style.color=style.getPropertyValue('--komi-panel').trim();
    document.body.append(probe);
    try{return style.backgroundColor===getComputedStyle(probe).color;}
    finally{probe.remove();}
  });
  const disabledPaint=await createButton.evaluate(el=>getComputedStyle(el).backgroundColor);
  await hostPage.locator('#partyAnimeSearch').fill('тест');
  await hostPage.locator('#partyRoomName').fill('Сохранённое название');
  await hostPage.locator('#partyCreateForm input[type="checkbox"]').check();
  await hostPage.locator('#partyRefreshRooms').click();
  assert.equal(await hostPage.locator('#partyRoomName').inputValue(),'Сохранённое название');
  assert.equal(await hostPage.locator('#partyCreateForm input[type="checkbox"]').isChecked(),true);
  assert.equal(await hostPage.locator('#partyAnimePick').inputValue(),'1');
  await hostPage.mouse.move(0,0);
  await assertPartyPalette();
  assert.notEqual(await createButton.evaluate(el=>getComputedStyle(el).backgroundColor),disabledPaint);
  await hostPage.screenshot({path:path.join(output,'cinema-party-lobby-desktop.png')});
  await hostPage.setViewportSize({width:390,height:844});
  const compact=await hostPage.locator('#watchPartyModalContent').evaluate(x=>({w:x.clientWidth,scroll:x.scrollWidth}));
  assert.ok(compact.scroll<=compact.w+1,JSON.stringify(compact));
  assert.equal(await hostPage.locator('.komi-side-nav').isVisible(),false);
  await assertPartyPalette();
  await hostPage.screenshot({path:path.join(output,'cinema-party-lobby-mobile.png')});
  await hostPage.evaluate(()=>{
    const form=document.getElementById('partyCreateForm');
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  });
  await hostPage.locator('#partyVideoElement').waitFor({timeout:8000});
  assert.equal(state.name,'Сохранённое название');
  assert.equal(roomCreates,1,'Enter-style duplicate submits must create only one room');
  assert.equal(state.source,'Direct','New room should start with controllable media');
  assert.deepEqual(submitErrors,[],'Submitting without event.submitter must not throw');
  await hostPage.evaluate(()=>leaveWatchPartyRoom());
  // Creating a room from a native player should use the current paused position.
  await hostPage.evaluate(()=>createWatchPartyFromAnime('1','Тест момента',false,0,'Direct',85));
  await hostPage.locator('#partyVideoElement').waitFor({timeout:8000});
  assert.equal(state.position,85,'A controllable source must carry the starting playback time into the room');
  assert.equal(state.playing,false,'A room must start paused at the shared timestamp');
  assert.equal(roomCreates,2);
  await hostPage.evaluate(()=>leaveWatchPartyRoom());
  console.log('PASS two browser clients: seek, play/pause, bidirectional safe chat, source switch, entity decoding, leave cleanup and guarded Enter room submission (mock RPC/media)');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
