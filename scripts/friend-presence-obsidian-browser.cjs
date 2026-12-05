const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const base='https://friends.example.test';
const owner='a1111111-1111-4111-8111-111111111111';
const on='b2222222-2222-4222-8222-222222222222';
const off='c3333333-3333-4333-8333-333333333333';
const room='d4444444-4444-4444-8444-444444444444';
const assets={
  '/production.css':'komi.production.css',
  '/layout.css':'komi-browse.css',
  '/desktop.css':'komi-collect-motion.css',
  '/mobile.css':'komi-mobile.css',
  '/friends.css':'friends-obsidian.css',
  '/friend-party.js':'friend-party.js'
};

(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
  try {
    for(const width of [320,390,1440]){
      const page=await browser.newPage({viewport:{width,height:820},hasTouch:width<768,reducedMotion:width===390?'reduce':'no-preference'});
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      try{
        await page.route(base+'/**',route=>{
          const file=assets[new URL(route.request().url()).pathname];
          if(file)return route.fulfill({contentType:file.endsWith('.css')?'text/css':'text/javascript',body:fs.readFileSync(path.join(__dirname,'..',file))});
          return route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
            <link rel="stylesheet" href="/production.css"><link rel="stylesheet" href="/layout.css"><link rel="stylesheet" href="/desktop.css"><link rel="stylesheet" href="/mobile.css"><link rel="stylesheet" href="/friends.css"></head>
            <body class="komi-media-hub"><aside id="komiFriendsDrawer" class="komi-friends-drawer open"><div id="komiFriendsDrawerList" class="komi-friends-list">
            ${[on,off].map((id,i)=>`<div class="komi-friends-person" data-komi-drawer-user="${id}"><button type="button" class="komi-friends-identity"><span class="komi-drawer-avatar"><span class="komi-drawer-online" role="img" aria-label="Сейчас онлайн" hidden></span></span><span class="komi-friends-copy"><strong>Участник ${i}</strong></span></button></div>`).join('')}
            </div></aside><script>
            window.currentUser={authUserId:'${owner}'};
            window.animeList=[{id:42,title:'Очень длинное название тайтла для проверки переноса в две строки'},{id:43,title:'Скрытый тайтл без прав доступа'}];
            window.__presence={online:['${on}'],rooms:[null,{id:'${room}',user_id:'${on}',anime_id:42}]};
            window._supabase={rpc:(operation,args)=>{window.__request={operation,args};return Promise.resolve({data:window.__presence})}};
            window.closeFriendsDrawer=()=>document.querySelector('aside').classList.remove('open');
            window.joinWatchPartyRoom=id=>{window.__joined=id};
            </script><script src="/friend-party.js"></script></body></html>`});
        });
        await page.goto(base);
        await page.evaluate(()=>KomiFriendRooms.refreshPeople());
        assert.deepEqual(await page.evaluate(()=>window.__request),{operation:'komi_drawer_presence',args:{p_candidates:[on,off]}});
        const badge=page.locator('.komi-drawer-live');
        assert.equal(await badge.count(),1);
        await badge.waitFor();
        assert.match(await badge.innerText(),/Watch Party/i);
        assert.match(await badge.innerText(),/Очень длинное название/);
        assert.equal(await page.getByText('Скрытый тайтл без прав доступа').count(),0);
        assert.equal(await page.locator('.komi-drawer-online:not([hidden])').count(),1);
        const dot=page.locator('.komi-drawer-online:not([hidden])');
        assert.equal(await dot.evaluate(el=>getComputedStyle(el,'::after').color),'rgb(250, 250, 250)');
        const animation=await dot.evaluate(el=>getComputedStyle(el,'::after').animationName);
        assert.equal(animation==='none',width===390, 'only the reduced-motion case disables the pulse');
        const join=badge.getByRole('button');
        const quiet=await join.evaluate(el=>getComputedStyle(el).opacity);
        assert.equal(quiet,width<768?'1':'0','touch controls visible without hover');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,'no viewport overflow');
        assert.ok(await badge.evaluate(el=>el.scrollWidth<=el.clientWidth),'no badge overflow with a long title');
        await join.focus();
        await page.waitForFunction(()=>getComputedStyle(document.activeElement).opacity==='1');
        await page.evaluate(()=>{window.__presence={online:[],rooms:[]};return KomiFriendRooms.refreshPeople();});
        assert.equal(await badge.count(),0);
        assert.equal(await page.locator('.komi-drawer-online:not([hidden])').count(),0);
        assert.equal(await page.locator('.komi-friends-identity').first().evaluate(el=>el===document.activeElement),true);
        await page.evaluate(({room,on})=>{
          window.__presence={online:[],rooms:[{id:room,user_id:on,anime_id:42}]};
          return KomiFriendRooms.refreshPeople();
        },{room,on});
        await join.focus();
        if(width<768)await join.tap();
        else await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(()=>window.__joined),room);
        await badge.waitFor({state:'detached'});
        await page.evaluate(async owner=>{
          const drawer=document.getElementById('komiFriendsDrawer');
          drawer.classList.add('open');
          await new Promise(resolve=>setTimeout(resolve,0));
          const oldQuery=_supabase.rpc;
          let reply;
          _supabase.rpc=()=>new Promise(resolve=>{reply=resolve;});
          const inFlight=KomiFriendRooms.refreshPeople();
          window.currentUser={authUserId:owner.replace(/^a/,'e')};
          _supabase.rpc=async()=>({data:{online:[],rooms:[]}});
          await KomiFriendRooms.refreshPeople();
          reply({data:window.__presence});
          await inFlight;
          _supabase.rpc=oldQuery;
        },owner);
        assert.equal(await badge.count(),0,'responses from a prior account never restore inline badges');
        assert.deepEqual(errors,[]);
        console.log('PASS '+width+'px: private-by-default presence, long title, focus/tap, join, stale data removal');
      }finally{await page.close();}
    }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
