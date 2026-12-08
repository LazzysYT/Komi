'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let chromium;try { ({chromium}=require('playwright')); } catch {}
const source=fs.readFileSync(path.join(__dirname,'../watch-party.js'),'utf8');
const origin='https://party-title.test';

test('Watch Party resolves the requested title instead of selecting an unrelated catalog entry', {skip:!chromium,timeout:15000}, async()=>{
    const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
    try {
        const page=await browser.newPage();
        page.setDefaultTimeout(3500);
        await page.route('**/*',route=>{
            const url=new URL(route.request().url());
            if (url.origin!==origin) return route.abort();
            if (url.pathname==='/') return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><main id="watchPartyModal"><div id="watchPartyModalContent"></div></main><script src="/watch-party.js"></script>'});
            if (url.pathname==='/watch-party.js') return route.fulfill({contentType:'application/javascript; charset=utf-8',body:source});
            return route.fulfill({status:404});
        });
        await page.goto(origin);
        await page.evaluate(()=>{
            window.currentUser={authUserId:'owner'};
            window._supabase={rpc:async()=>({data:[]})};
            window.openAuthModal=()=>{window.loginOffered=true;};
            window.animeList=[{id:'17',title:'Другое аниме',episodeCount:1}];
            window.detailsRequested=[];
            window.ensureKomiAnimeDetails=candidate=>{
                window.detailsRequested.push(candidate.id);
                return new Promise((resolve,reject)=>{
                    window.releaseDetails=(opts={})=>{
                        if(opts.reject) {reject(Error('offline'));return;}
                        Object.assign(candidate,{title:'Запрошенное аниме',episodes:opts.empty?[]:[{season:1,number:1}]});
                        resolve(candidate);
                    };
                });
            };
        });
        const picker=page.locator('#partyAnimePick'), submit=page.getByRole('button',{name:'Создать комнату'});
        await page.evaluate(()=>openWatchPartyHub('5114'));
        assert.deepEqual(await page.evaluate(()=>window.detailsRequested),['5114']);
        assert.equal(await picker.inputValue(),'');
        assert.equal(await submit.isDisabled(),true);
        await page.evaluate(()=>window.releaseDetails());
        await page.waitForFunction(()=>document.getElementById('partyAnimePick').value==='5114');
        assert.equal(await submit.isDisabled(),false);
        await page.evaluate(()=>openWatchPartyHub('21'));
        await page.getByRole('searchbox',{name:'Найти аниме'}).fill('Другое');
        assert.equal(await picker.inputValue(),'17');
        await page.evaluate(async()=>{window.releaseDetails();await new Promise(resolve=>setTimeout(resolve,0));});
        assert.equal(await picker.inputValue(),'17');
        assert.equal(await picker.locator('option[value="21"]').count(),0);

        await page.evaluate(()=>openWatchPartyHub('22'));
        await page.getByRole('searchbox',{name:'Найти аниме'}).fill('нет совпадений');
        await page.getByRole('searchbox',{name:'Найти аниме'}).fill('');
        assert.equal(await picker.inputValue(),'');
        await page.evaluate(async()=>{window.releaseDetails();await new Promise(resolve=>setTimeout(resolve,0));});
        assert.equal(await picker.inputValue(),''); // Typing and clearing is still explicit intent.

        await page.evaluate(()=>openWatchPartyHub('23'));
        await page.evaluate(()=>window.releaseDetails({reject:true}));
        await page.getByText('Аниме по ссылке недоступно.',{exact:false}).waitFor();
        assert.equal(await submit.isDisabled(),true);
        await page.evaluate(async()=>{window.currentUser=null;await openWatchPartyHub('24');});
        assert.equal(await page.evaluate(()=>window.loginOffered),true);
        assert.deepEqual(await page.evaluate(()=>window.detailsRequested),['5114','21','22','23']);
    } finally { await browser.close(); }
});
