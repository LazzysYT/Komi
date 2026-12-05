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
        for(const width of [1440,390,320]){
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
                        : name==='komi_party' ? (action==='state' ? Object.assign(room,args) : room) : []},
                    from:()=>({select:()=>({in:()=>Promise.resolve({data:[]})})})};
                window.testClipboard='';
                Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.testClipboard=value;}}});
                await enterParty(room);
            },{origin,artwork});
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
            assert.equal(panes.chatBg,'rgba(10, 10, 10, 0.9)');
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
            await page.close();
        }
    } finally {await browser.close();}
});
