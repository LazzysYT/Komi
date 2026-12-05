'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');

const root=path.resolve(__dirname,'..');
const origin='https://komi-party-obsidian.test';
const artwork='/komi-obsidian-mark.svg';
test('Watch Party Obsidian: native versus external, grayscale stack, safe copy, responsive split', {timeout:55000}, async()=>{
    const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
    try {
        for(const width of [1440,390,320]){
            const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
            page.setDefaultTimeout(5500);
            await page.route('**/*',route=>{
                const url=new URL(route.request().url());
                if(url.origin!==origin) return route.abort();
                if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
                const target=path.resolve(root,url.pathname==='/'?'index.html':url.pathname.slice(1));
                if(!target.startsWith(root+path.sep)||!fs.existsSync(target)||!fs.statSync(target).isFile())return route.fulfill({status:404});
                return route.fulfill({path:target});
            });
            await page.goto(origin,{waitUntil:'load'});
            await page.evaluate(async({origin,artwork})=>{
                const room={id:'private-test-room',host:'host',anime_id:'1',name:'Смотрим вместе',episode:0,source:'Direct',
                    position:0,playing:false,messages:[],max_participants:10,private:true,changed_at:new Date().toISOString()};
                currentUser={authUserId:'host',username:'host'};
                animeList=[{id:'1',title:'Тест',komiDetailsLoaded:true,episodes:[{season:1,number:1,sources:{
                    Direct:'https://media.test/video.mp4',Embed:'https://media.test/player'
                }}]}];
                _supabase={rpc:async(name,{action,args})=>({data:name==='komi_party_presence'
                        ? [...Array(8)].map((_,index)=>({username:'partyuser_'+index,displayName:'Участник '+index,host:index===4,avatarUrl:origin+artwork}))
                        : name==='komi_party' ? (action==='state' ? Object.assign(room,args) : room) : []}),
                    from:()=>({select:()=>({in:()=>Promise.resolve({data:[]})})})};
                window.testClipboard='';
                Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.testClipboard=value;}}});
                await enterParty(room);
            },{origin,artwork});
            const header=page.locator('.komi-party-room-header');
            const layout=page.locator('.komi-party-room-layout');
            const badge=header.locator('#partySyncBadge');
            assert.equal(await badge.textContent(),'LIVE SYNC');
            assert.equal(await badge.getAttribute('data-live'),'true');
            assert.equal(await badge.evaluate(el=>getComputedStyle(el,'::before').backgroundColor),'rgb(250, 250, 250)');
            const avatars=header.locator('.komi-party-avatar-stack .komi-party-member-avatar');
            assert.equal(await avatars.count(),6);
            assert.match(await avatars.first().getAttribute('title'),/Участник 4 · ведущий/);
            assert.equal(await avatars.last().textContent(),'+3');
            assert.equal(await avatars.first().locator('img').evaluate(el=>getComputedStyle(el).filter),'grayscale(1)');
            await header.getByText('Участники: 8 / 10',{exact:true}).click();
            assert.equal(await header.locator('.komi-party-member-list li:visible').count(),8);
            await header.getByText('Участники: 8 / 10',{exact:true}).click();
            assert.equal(await header.locator('.komi-party-member-list li:visible').count(),0);
            const copy=header.getByRole('button',{name:'Пригласить',exact:true});
            await copy.click();
            await header.getByRole('status').filter({hasText:'Ссылка скопирована!'}).waitFor();
            assert.equal(await page.evaluate(()=>window.testClipboard),origin+'/?party=private-test-room');
            assert.match(await header.locator('#partyPrivateInviteNote').textContent(),/приглашённые по нику/);
            if(width===1440) {
                await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('Clipboard disabled');};});
                await copy.click();
                await header.locator('#partyInviteLink').waitFor();
                assert.equal(await header.locator('#partyInviteLink').inputValue(),origin+'/?party=private-test-room');
            }
            const panes=await layout.evaluate(el=>{
                const screen=el.querySelector('.komi-party-screen-panel').getBoundingClientRect();
                const chat=el.querySelector('.komi-party-social-panel');
                const box=chat.getBoundingClientRect();
                return {screenRight:screen.right,screenBottom:screen.bottom,chatX:box.left,chatY:box.top,
                    chatBg:getComputedStyle(chat).backgroundColor,scrollWidth:document.documentElement.scrollWidth};
            });
            assert.equal(panes.chatBg,'rgba(10, 10, 10, 0.9)');
            if(width===1440)assert.ok(panes.chatX>=panes.screenRight);
            else assert.ok(panes.chatY>=panes.screenBottom);
            assert.ok(panes.scrollWidth<=width+1);
            await page.selectOption('#partyDubbing','1');
            assert.equal(await badge.textContent(),'ВНЕШНИЙ ПЛЕЕР');
            assert.equal(await badge.getAttribute('data-live'),'false');
            await page.close();
        }
    } finally {await browser.close();}
});
