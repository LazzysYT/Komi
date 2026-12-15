'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');

const root=path.resolve(__dirname,'..');
const origin='https://komi-party-obsidian.test';
const artwork='/komi-obsidian-mark.svg';
const media=path.join(root,'assets/hero/komi-promo-loop.mp4');
test('Watch Party Obsidian: genuine sync, grayscale stack, safe copy, responsive split', {timeout:55000}, async()=>{
    const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
    try {
        for(const width of [1440,768,390,375,320]){
            const page=await browser.newPage({viewport:{width,height:900},reducedMotion:width===1440?'no-preference':'reduce',hasTouch:width<500});
            page.setDefaultTimeout(5500);
            let releaseMedia;
            const mediaReady = new Promise(resolve=>{releaseMedia=resolve;});
            await page.route('**/*',async route=>{
                const url=new URL(route.request().url());
                if(url.origin!==origin) return route.abort();
                if(url.pathname==='/party-test-native.mp4'){
                    await mediaReady;
                    return route.fulfill({path:media,contentType:'video/mp4'});
                }
                if(url.pathname==='/party-test-broken.mp4')return route.fulfill({status:404});
                if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
                const target=path.resolve(root,url.pathname==='/'?'index.html':url.pathname.slice(1));
                if(!target.startsWith(root+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile())return route.fulfill({status:404});
                return route.fulfill({path:target});
            });
            await page.goto(origin,{waitUntil:'load'});
            await page.evaluate(async({origin,artwork})=>{
                const room={id:'private-test-room',host:'host',anime_id:'1',name:'Смотрим вместе',episode:0,source:'Direct',
                    position:0,playing:false,messages:[{author:'Участник'.repeat(15),text:'сообщение'.repeat(28)}],
                    max_participants:10,private:true,changed_at:new Date().toISOString()};
                currentUser={authUserId:'host',username:'host'};
                animeList=[{id:'1',title:'Тест',komiDetailsLoaded:true,episodes:[{season:1,number:1,sources:{
                    Direct:origin+'/party-test-native.mp4',Embed:'https://media.test/player',Broken:origin+'/party-test-broken.mp4'
                }}]}];
                window.failPartyReads=false;
                _supabase={rpc:async(name,{action,args})=>window.failPartyReads && name==='komi_party' && ['read','heartbeat'].includes(action)
                    ? {error:{message:'fixture offline'}} : {data:name==='komi_party_presence'
                        ? [...Array(8)].map((_,index)=>({username:'partyuser_'+index,displayName:'Участник '+index,host:index===4,avatarUrl:origin+artwork}))
                        : name==='komi_party' ? (action==='list' ? [room] : action==='state' ? Object.assign(room,args) : room) : []},
                    from:()=>({select:()=>({in:()=>Promise.resolve({data:[]})})})};
                window.testClipboard='';
                Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.testClipboard=value;}}});
                await openWatchPartyHub('1');
            },{origin,artwork});
            const lobby=page.locator('.komi-party-lobby');
            const activeRoom=lobby.getByRole('button',{name:/Присоединиться/});
            await activeRoom.waitFor();
            assert.equal(await lobby.locator('#partyAnimePick').inputValue(),'1');
            assert.equal(await activeRoom.getByText('В эфире').count(),1);
            assert.equal(await activeRoom.getByRole('img',{name:'Приватная комната'}).count(),1);
            assert.equal(await activeRoom.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(17, 17, 22)');
            assert.equal(await activeRoom.locator('.komi-party-lobby-join').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(244, 244, 246)');
            await activeRoom.click();
            const header=page.locator('.komi-party-room-header');
            const layout=page.locator('.komi-party-room-layout');
            const badge=header.locator('#partySyncBadge');
            assert.equal(await badge.textContent(),'ЗАГРУЗКА');
            assert.equal(await badge.getAttribute('data-live'),'false');
            releaseMedia();
            await badge.getByText('LIVE SYNC',{exact:true}).waitFor();
            assert.equal(await badge.getAttribute('data-live'),'true');
            assert.equal(await badge.evaluate(el=>getComputedStyle(el,'::before').backgroundColor),'rgb(250, 250, 250)');
            assert.equal(await badge.evaluate(el=>getComputedStyle(el,'::before').animationName),width===1440?'komi-party-pulse':'none');
            const avatars=header.locator('.komi-party-avatar-stack .komi-party-member-avatar');
            assert.equal(await avatars.count(),6);
            assert.match(await avatars.first().getAttribute('title'),/Участник 4 · ведущий/);
            assert.equal(await avatars.last().textContent(),'+3');
            assert.equal(await avatars.first().locator('img').evaluate(el=>getComputedStyle(el).filter),'grayscale(1)');
            assert.equal(await avatars.first().evaluate(el=>getComputedStyle(el).borderTopColor),'rgba(255, 255, 255, 0.3)');
            await header.getByText('Участники: 8 / 10',{exact:true}).click();
            assert.equal(await header.locator('.komi-party-member-list li:visible').count(),8);
            assert.equal(await header.locator('.komi-party-member-role[data-host=true]').textContent(),'ведущий');
            assert.equal(await header.locator('.komi-party-member-role[data-host=false]').count(),7);
            await header.getByText('Участники: 8 / 10',{exact:true}).click();
            assert.equal(await header.locator('.komi-party-member-list li:visible').count(),0);
            const copy=header.getByRole('button',{name:'Пригласить',exact:true});
            assert.equal(await copy.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(250, 250, 250)');
            await copy.click();
            await header.getByRole('status').filter({hasText:'Ссылка скопирована!'}).waitFor();
            assert.equal(await page.evaluate(()=>window.testClipboard),origin+'/?party=private-test-room');
            assert.match(await header.locator('#partyPrivateInviteNote').textContent(),/приглашённые по нику/);
            await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('Clipboard disabled');};});
            await copy.click();
            const manual=header.locator('#partyInviteLink');
            await manual.waitFor();
            assert.equal(await manual.inputValue(),origin+'/?party=private-test-room');
            assert.equal(await manual.evaluate(el=>document.activeElement===el && el.selectionEnd-el.selectionStart===el.value.length),true);
            const panes=await layout.evaluate(el=>{
                const screen=el.querySelector('.komi-party-screen-panel').getBoundingClientRect();
                const chat=el.querySelector('.komi-party-social-panel');
                const box=chat.getBoundingClientRect();
                return {screenRight:screen.right,screenBottom:screen.bottom,chatX:box.left,chatY:box.top,
                    chatBg:getComputedStyle(chat).backgroundColor,blur:getComputedStyle(chat).backdropFilter,
                    scrollWidth:document.documentElement.scrollWidth,
                    roomOverflow:document.getElementById('watchPartyModalContent').scrollWidth-document.getElementById('watchPartyModalContent').clientWidth,
                    chatOverflow:document.getElementById('partyChatBox').scrollWidth-document.getElementById('partyChatBox').clientWidth};
            });
            assert.equal(panes.chatBg,'rgba(13, 13, 13, 0.96)');
            assert.equal(panes.blur,'blur(24px)');
            if(width===1440)assert.ok(panes.chatX>=panes.screenRight);
            else assert.ok(panes.chatY>=panes.screenBottom);
            assert.ok(panes.scrollWidth<=width+1);
            assert.ok(panes.roomOverflow<=1 && panes.chatOverflow<=1,JSON.stringify(panes));
            if(width===1440) {
                await page.evaluate(()=>{window.failPartyReads=true;});
                await badge.getByText('НЕТ СВЯЗИ',{exact:true}).waitFor();
                assert.equal(await badge.getAttribute('data-live'),'false');
                await page.evaluate(()=>{window.failPartyReads=false;});
                await badge.getByText('LIVE SYNC',{exact:true}).waitFor();
            }
            await page.selectOption('#partyDubbing',{label:'Broken'});
            await badge.getByText('ВИДЕО НЕДОСТУПНО',{exact:true}).waitFor();
            assert.equal(await badge.getAttribute('data-live'),'false');
            await page.selectOption('#partyDubbing',{label:'Embed · внешний плеер'});
            assert.equal(await badge.textContent(),'ВНЕШНИЙ ПЛЕЕР');
            assert.equal(await badge.getAttribute('data-live'),'false');
            const externalScreen=page.locator('#partyPlayerFrame.komi-external-playback-frame');
            assert.equal(await externalScreen.locator('iframe').getAttribute('aria-describedby'),'partySyncMode');
            assert.equal(await externalScreen.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(9, 9, 13)');
            assert.match(await page.locator('#partySyncMode').textContent(),/Запуск, пауза и перемотка внешнего плеера не синхронизируются/);
            await page.selectOption('#partyDubbing',{label:'Direct'});
            await badge.getByText('LIVE SYNC',{exact:true}).waitFor();
            assert.equal(await externalScreen.count(),0);
            assert.equal(await page.locator('#partyEmbedElement').isVisible(),false);
            await page.close();
        }
    } finally {await browser.close();}
});

test('390px Watch Party keeps playback and the composer inside the keyboard-adjusted viewport', {timeout:50000}, async()=>{
    const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
    try {
        for(const visualOnly of [true,false]){
            const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
            page.setDefaultTimeout(6000);
            if(visualOnly){
                await page.addInitScript(()=>{
                    const viewport=new EventTarget();
                    Object.assign(viewport,{width:390,height:844,offsetTop:0,scale:1});
                    Object.defineProperty(window,'visualViewport',{value:viewport});
                    window.shiftKeyboard=(height,offsetTop,event)=>{
                        Object.assign(viewport,{height,offsetTop});
                        viewport.dispatchEvent(new Event(event));
                    };
                });
            }
            await page.route('**/*',route=>{
                const url=new URL(route.request().url());
                if(url.origin!==origin)return route.abort();
                if(url.pathname==='/keyboard-video.mp4')return route.fulfill({path:media,contentType:'video/mp4'});
                if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
                const file=path.resolve(root,url.pathname==='/'?'index.html':url.pathname.slice(1));
                return file.startsWith(root+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile()
                    ? route.fulfill({path:file}) : route.fulfill({status:404});
            });
            await page.goto(origin,{waitUntil:'load'});
            assert.match(await page.locator('meta[name=viewport]').getAttribute('content'),/interactive-widget=resizes-content/);
            await page.evaluate(async origin=>{
                const room={id:'keyboard-fixture',host:'host',anime_id:'1',name:'Длинное название мобильной комнаты для проверки клавиатуры',
                    episode:0,source:'Direct',position:0,playing:false,max_participants:10,private:true,changed_at:new Date().toISOString(),
                    messages:Array.from({length:24},(_,i)=>({id:i,author:'Участник',text:'Сообщение '+i}))};
                currentUser={authUserId:'host',username:'host'};
                animeList=[{id:'1',title:'Тест',komiDetailsLoaded:true,episodes:[{season:1,number:1,sources:{Direct:origin+'/keyboard-video.mp4'}}]}];
                window.chatFixture={sent:[],finish:null};
                _supabase={rpc:async(name,params={})=>{
                    if(name!=='komi_party')return {data:[]};
                    if(params.action==='chat'){
                        const text=params.args.message;
                        chatFixture.sent.push(text);
                        const ok=await new Promise(resolve=>{chatFixture.finish=resolve;});
                        if(!ok)return {error:{message:'fixture network error'}};
                        room.messages.push({id:100+chatFixture.sent.length,author:'Участник',text});
                    }
                    return {data:room};
                },from:()=>({select:()=>({in:()=>Promise.resolve({data:[]})})})};
                await enterParty(room);
            },origin);
            const modal=page.locator('#watchPartyModal');
            const player=modal.locator('#partyPlayerFrame');
            const field=modal.getByRole('textbox',{name:'Новое сообщение'});
            const chat=modal.locator('#partyChatBox');
            const measure=()=>modal.evaluate(el=>{
                const viewport=visualViewport;
                const measure=selector=>{
                    const rect=el.querySelector(selector).getBoundingClientRect();
                    return {top:rect.top-viewport.offsetTop,bottom:rect.bottom-viewport.offsetTop,height:rect.height};
                };
                const list=el.querySelector('#partyChatBox');
                const room=el.querySelector('.komi-party-room-layout');
                return {screen:viewport.height,modal:el.getBoundingClientRect().height,
                    player:measure('#partyPlayerFrame'),input:measure('#partyChat textarea'),
                    send:measure('#partyChat button'),chatHeight:list.clientHeight,
                    chatScrollable:getComputedStyle(list).overflowY==='auto',
                    nearLatest:list.scrollHeight-list.clientHeight-list.scrollTop<4,roomScroll:room.scrollTop,overflow:el.scrollWidth>el.clientWidth+1};
            });
            await player.waitFor();
            const initialHeight=await modal.evaluate(el=>el.getBoundingClientRect().height);
            assert.ok(initialHeight>=800);
            const content=modal.locator('#watchPartyModalContent');
            assert.equal(await content.evaluate(el=>getComputedStyle(el).borderTopLeftRadius),'18px');
            await modal.getByRole('button',{name:'Развернуть просмотр на весь экран'}).click();
            assert.equal(await content.evaluate(el=>getComputedStyle(el).borderTopLeftRadius),'0px');
            await modal.getByRole('button',{name:'Вернуться к окну с закруглёнными краями'}).click();
            await chat.evaluate(el=>{el.scrollTop=el.scrollHeight;});
            await field.tap();
            if(visualOnly)await page.evaluate(()=>shiftKeyboard(420,0,'resize'));
            else await page.setViewportSize({width:390,height:420});
            await modal.and(page.locator('[data-wp-keyboard]')).waitFor();
            await page.waitForFunction(()=>{
                const el=document.getElementById('partyChatBox');
                return el.scrollHeight-el.clientHeight-el.scrollTop<4;
            });
            if(visualOnly){
                await page.evaluate(()=>shiftKeyboard(420,74,'scroll'));
                await page.waitForFunction(()=>document.getElementById('watchPartyModal').style.getPropertyValue('--wp-top')==='74px');
            }
            const geo=await measure();
            for(const key of ['player','input','send']){
                assert.ok(geo[key].height>0 && geo[key].top>=-1 && geo[key].bottom<=geo.screen+1, JSON.stringify(geo));
            }
            assert.ok(geo.player.height>=85 && geo.chatHeight>40 && geo.chatScrollable && geo.nearLatest, JSON.stringify(geo));
            assert.equal(geo.roomScroll,0);
            assert.equal(geo.overflow,false);
            assert.equal(await field.evaluate(el=>document.activeElement===el),true);
            assert.equal(await modal.getByRole('heading',{name:'Очередь серий'}).isVisible(),false);

            // Neither pointer-down nor sending a request may blur the textarea.
            await field.evaluate(el=>{
                window.chatBlurs=0;
                el.addEventListener('blur',()=>window.chatBlurs++);
            });
            const send=modal.locator('#partyChat button[type=submit]');
            const assertStable=async(allowStatusGrowth=false)=>{
                assert.equal(await field.evaluate(el=>document.activeElement===el),true);
                assert.equal(await page.evaluate(()=>window.chatBlurs),0);
                const current=await measure();
                assert.equal(current.screen,geo.screen);
                assert.equal(current.modal,geo.modal);
                if(!allowStatusGrowth)assert.equal(current.input.bottom,geo.input.bottom);
                else assert.ok(current.input.top>=0 && current.input.bottom<=current.screen);
                assert.equal(await field.isEnabled(),true);
            };
            const pending=async (count,recovering=false)=>{
                await page.waitForFunction(count=>chatFixture.sent.length===count,count);
                assert.equal(await field.inputValue(),'');
                assert.equal(await send.isEnabled(),false);
                await assertStable(recovering);
            };
            const finish=async ok=>{
                await page.evaluate(result=>chatFixture.finish(result),ok);
                await modal.getByRole('button',{name:'Отправить',exact:true}).waitFor();
                await assertStable(!ok || await modal.locator('#partyChatRecovery').isVisible());
            };
            await field.fill('Первое');
            await field.dispatchEvent('compositionstart');
            // Safari may report this Enter without the isComposing flag.
            await field.dispatchEvent('keydown',{key:'Enter',isComposing:false});
            await field.evaluate(el=>el.form.requestSubmit());
            assert.equal(await page.evaluate(()=>chatFixture.sent.length),0);
            assert.equal(await field.inputValue(),'Первое');
            assert.equal(await send.isEnabled(),false);
            // Replace the DOM value without emitting input, as native completion can do.
            await field.evaluate(el=>{el.value='Первое сообщение';});
            await field.dispatchEvent('compositionend');
            await send.tap();
            await pending(1);
            await field.fill('Второе сообщение');
            await field.press('Enter');
            assert.equal(await page.evaluate(()=>chatFixture.sent.length),1);
            await finish(true);
            assert.equal(await field.inputValue(),'Второе сообщение');
            await field.press('Enter');
            await pending(2);
            await finish(true);
            await field.fill('Третье сообщение');
            await send.tap();
            await pending(3);
            await finish(true);
            assert.deepEqual(await page.evaluate(()=>chatFixture.sent),['Первое сообщение','Второе сообщение','Третье сообщение']);
            await field.fill('Черновик без ответа');
            await field.press('Enter');
            await pending(4);
            await finish(false);
            assert.equal(await field.inputValue(),'Черновик без ответа');
            await field.press('Enter');
            await pending(5);
            await field.fill('Новый черновик пока сеть отвечает');
            await finish(false);
            assert.equal(await field.inputValue(),'Новый черновик пока сеть отвечает');
            const restore=modal.getByRole('button',{name:'Вернуть неотправленный текст'});
            await restore.waitFor({timeout:1500});
            assert.equal(await restore.isEnabled(),false);
            await field.press('Enter');
            await pending(6,true);
            await field.fill('Временный текст');
            await field.clear();
            await finish(false);
            assert.equal(await field.inputValue(),'');
            assert.equal(await restore.isEnabled(),true);
            await restore.tap();
            assert.equal(await field.inputValue(),'Черновик без ответа');
            await assertStable(true);
            await field.press('Enter');
            await pending(7,true);
            await finish(true);
            await restore.tap();
            assert.equal(await field.inputValue(),'Новый черновик пока сеть отвечает');
            assert.equal(await restore.isVisible(),false);
            assert.equal(await page.evaluate(()=>chatFixture.sent.length),7);
            await assertStable(true);


            await page.context().setOffline(true);
            await field.fill('Черновик во время разрыва связи');
            await field.press('Enter');
            await modal.getByText('Нет связи. Черновик сохранён.').waitFor();
            assert.equal(await field.inputValue(),'Черновик во время разрыва связи');
            assert.equal(await page.evaluate(()=>chatFixture.sent.length),7);
            await page.context().setOffline(false);
            await modal.getByText('Нет связи. Черновик сохранён.').waitFor({state:'hidden'});
            assert.equal(await field.inputValue(),'Черновик во время разрыва связи');
            await assertStable(true);

            // Closing the keyboard restores controls and normal height.
            await field.blur();
            if(visualOnly)await page.evaluate(()=>shiftKeyboard(844,24,'resize'));
            else await page.setViewportSize({width:390,height:844});
            await modal.getByRole('heading',{name:'Очередь серий'}).waitFor();
            assert.ok(await modal.evaluate(el=>el.getBoundingClientRect().height)>=800);
            assert.equal(await modal.getAttribute('data-wp-keyboard'),null);
            if(visualOnly)await page.evaluate(()=>shiftKeyboard(844,0,'scroll'));
            await modal.getByRole('button',{name:'Закрыть комнату'}).click();
            await modal.waitFor({state:'hidden'});
            if(visualOnly)await page.evaluate(()=>shiftKeyboard(480,56,'scroll'));
            await page.evaluate(()=>new Promise(requestAnimationFrame));
            assert.deepEqual(await modal.evaluate(el=>[
                el.style.getPropertyValue('--wp-vh'),el.style.getPropertyValue('--wp-top'),el.hasAttribute('data-wp-keyboard')
            ]),['','',false]);
            await page.close();
        }
    }finally{await browser.close();}
});
