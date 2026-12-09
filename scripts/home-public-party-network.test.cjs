'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const source=readFileSync(path.resolve(__dirname,'../watch-party.js'),'utf8');
const origin='https://komi-home-public-party.test';
const endpoint='/rest/v1/rpc/get_homepage_public_watch_party';

test('homepage uses only the minimal Watch Party endpoint, also when it is missing', {timeout:20000},async()=>{
    const browser=await chromium.launch({headless:true,
        executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
    try {
        const page=await browser.newPage({viewport:{width:1440,height:900}});
        const requests=[];
        let fail=false;
        await page.route(origin+'/**',async route=>{
            const request=route.request();
            const url=new URL(request.url());
            if (url.pathname==='/') return route.fulfill({contentType:'text/html; charset=utf-8',
                body:'<!doctype html><main id="mainContainer"><div class="komi-home-discovery"><div id="heroSlider"><div class="hero-slide active" data-komi-hero-title-id="7" aria-label="Фрирен 2"></div><div id="komiHomePublicParty" hidden></div></div></div></main>'});
            if (!url.pathname.startsWith('/rest/v1/rpc/')) return route.fulfill({status:404});
            requests.push({pathname:url.pathname,method:request.method(),body:request.postDataJSON()});
            if (url.pathname!==endpoint || fail) {
                return route.fulfill({status:404,json:{code:'PGRST202'}});
            }
            return route.fulfill({json:[{id:'f675c9a1-91d0-47dc-b0bf-08819b1a874f',
                anime_id:'7',touched_at:new Date().toISOString()}]});
        });
        await page.goto(origin);
        await page.evaluate(()=>{
            window.currentUser=null;
            window.currentView='home';
            window.animeList=[{id:'7',title:'Фрирен 2'}];
            // Use real fetch so a wrong RPC name, fallback, or arguments are
            // visible in recorded browser traffic instead of just a function spy.
            window._supabase={rpc:async(name,args)=>{
                const response=await fetch('/rest/v1/rpc/'+name,{
                    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args??{})
                });
                const json=await response.json();
                return response.ok?{data:json,error:null}:{data:null,error:json};
            }};
        });
        await page.addScriptTag({content:source});
        const widget=page.locator('#komiHomePublicParty');
        assert.equal(await widget.isVisible(),false);
        assert.deepEqual(requests,[]);
        const auth=uid=>page.evaluate(uid=>{
            window.currentUser=uid?{authUserId:uid}:null;
            document.querySelector('.komi-home-discovery').dataset.komiHomeOwner=uid||'';
        },uid);
        await auth('test-1');
        assert.deepEqual(requests,[],'no network at first paint');
        await widget.getByText('Фрирен 2').waitFor({timeout:5500});
        const expected={pathname:endpoint,method:'POST',body:{}};
        assert.deepEqual(requests,[expected]);
        await auth(null);
        await widget.waitFor({state:'hidden'});
        fail=true;
        const response=page.waitForResponse(origin+endpoint,{timeout:5500});
        await auth('test-2');
        assert.equal((await response).status(),404);
        await page.waitForTimeout(140);
        assert.equal(await widget.isVisible(),false);
        assert.deepEqual(requests,[expected,expected],'do not fall back to the invitation-bearing lobby');
    } finally {
        await browser.close();
    }
});
