'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let chromium;try { ({chromium}=require('playwright')); } catch {}
const source=fs.readFileSync(path.join(__dirname,'../komi-comments.js'),'utf8');
const origin='https://title-avatar.test';

test('standalone anime details display validated current avatars without the SPA, falling back to initials', {skip:!chromium,timeout:15000}, async()=>{
    const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
    try {
        const page=await browser.newPage();
        page.setDefaultTimeout(3500);
        const requests=[];
        page.on('request',req=>requests.push(req.url()));
        await page.route('**/*',route=>{
            const url=new URL(route.request().url());
            if (url.origin!==origin) return route.abort();
            if (url.pathname==='/') return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><main id="details"></main><script src="/komi-comments.js"></script>'});
            if (url.pathname==='/komi-comments.js') return route.fulfill({contentType:'application/javascript; charset=utf-8',body:source});
            if (url.pathname==='/good.svg' || url.pathname==='/animated.gif') return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'});
            return route.fulfill({status:404});
        });
        await page.goto(origin);
        await page.evaluate(()=>{
            const rows=['valid','broken','credentials','script','http','overlong','11111111-2222-4333-8444-555555555555','66666666-7777-4888-8999-000000000000'].map((id,i)=>({
                id:i+1, anime_id:5114, season:null, episode_number:null, user_id:id, author_name:i>=6?'google_0123456789abcdef0123456789abcdef':'Аня',
                body:'Тест комментария', created_at:'2026-12-07T16:00:00Z'
            }));
            const profiles=[
                {user_id:'valid',username:'Аня Один',avatar_url:location.origin+'/good.svg?t=1765100000000'},
                {user_id:'broken',username:'Аня Два',avatar_url:location.origin+'/missing.svg'},
                {user_id:'credentials',username:'Аня Три',avatar_url:'https://me:secret@title-avatar.test/nope.svg'},
                {user_id:'script',username:'Аня Четыре',avatar_url:'javascript:alert(1)'},
                {user_id:'http',username:'Аня Пять',avatar_url:'http://title-avatar.test/nope.svg'},
                {user_id:'overlong',username:'Аня Шесть',avatar_url:location.origin+'/nope.svg?'+ 'a'.repeat(2050)},
                {user_id:'11111111-2222-4333-8444-555555555555',username:'google_11111111222243338444555555555555',display_name:'Коми Аниме',avatar_url:null}
            ];
            const client={
                storage:{from:() => ({getPublicUrl:()=> ({data:{publicUrl:location.origin+'/animated.gif'}})})},
                from(table){
                    const query={select:()=>query,is:()=>query,eq:()=>query,in:()=>query,order:()=>query,limit:()=>query,gt:()=>query,
                        then(resolve){resolve({data:table==='komi_comments'?rows:table==='komi_profiles'?profiles:table==='komi_premium_media'?
                        ['11111111-2222-4333-8444-555555555555','66666666-7777-4888-8999-000000000000'].map(user_id=>({user_id,avatar_path:user_id+'/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.gif'})):[]});}};
                    return query;
                }
            };
            window.KomiComments.mount(5114,{}, {container:document.getElementById('details'),client,getOwner:()=> 'viewer',loginUrl:'/login'});
        });
        const avatar=page.locator('[data-komi-comment-id="1"] .komi-written-avatar img');
        await avatar.waitFor();
        assert.equal(await avatar.getAttribute('src'),origin+'/good.svg?t=1765100000000');
        await page.waitForFunction(()=>document.querySelector('[data-komi-comment-id="2"] .komi-written-author-label')?.textContent==='Аня Два');
        await page.waitForFunction(()=>!document.querySelector('[data-komi-comment-id="2"] .komi-written-avatar img'));
        for (const [id,initial] of [[2,'АД'],[3,'АТ'],[4,'АЧ'],[5,'АП'],[6,'АШ']]) {
            const stamp=page.locator('[data-komi-comment-id="'+id+'"] .komi-written-avatar');
            assert.equal(await stamp.locator('img').count(),0);
            assert.equal(await stamp.textContent(),initial);
        }
        assert.ok(requests.some(url=>url===origin+'/missing.svg'));
        assert.ok(!requests.some(url=>url.includes('nope.svg')));
        const visible = page.locator('[data-komi-comment-id="7"]');
        const privateProfile = page.locator('[data-komi-comment-id="8"]');
        await visible.locator('img[src$="/animated.gif"]').waitFor({state:'attached'});
        assert.equal(await visible.locator('.komi-written-author-label').textContent(),'Коми Аниме');
        assert.equal(await privateProfile.locator('.komi-written-author-label').textContent(),'Участник Komi');
        assert.equal(await privateProfile.locator('img').count(),0);
        assert.ok(!(await page.locator('#komiAnimeComments').textContent()).includes('google_'));
        await page.emulateMedia({reducedMotion:'reduce'});
        await visible.locator('img').waitFor({state:'detached'});
        assert.equal(await visible.locator('.komi-written-avatar').textContent(),'КА');
    } finally { await browser.close(); }
});
