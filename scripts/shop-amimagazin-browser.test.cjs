'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const origin = 'https://komianime.online';
const root = path.join(__dirname, '..');
const styles = ['komi.production.css','komi-shop-v5.css','komi-living-profile.css','komi-shop-v6-goods.css'];
const scripts = ['komi-shop-icons.js','komi-shop-catalog.js','komi-shop-v3.js','komi-premium-store.js','komi-shop-social.js'];
const html = '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'+
  styles.map(f=>'<link rel="stylesheet" href="/'+f+'">').join('')+
  '<body style="background:#09090b;color:#fff"><main id="mainContainer"></main>'+
  scripts.map(f=>'<script src="/'+f+'"></script>').join('');

async function mount(page){
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1);
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/shop')return route.fulfill({contentType:'text/html',body:html});
    const vector=/^assets\/shop-(?:frame-wave|frames-atelier|station|title-cast|title-foil)\/[a-z0-9-]+\.svg$/.test(file);
    const illustration=/^assets\/shop-frame-illustrations\/(?:motion\/)?[a-z0-9-]+\.webp$/.test(file);
    if(![...styles,...scripts].includes(file)&&!vector&&!illustration)return route.abort();
    const contentType=illustration?'image/webp':vector?'image/svg+xml':file.endsWith('.css')?'text/css':'application/javascript';
    return route.fulfill({contentType,body:fs.readFileSync(path.join(root,file))});
  });
  await page.goto(origin+'/shop');
  await page.evaluate(async()=>{
    window.currentView='shop';
    const catalog=window.KomiShopCatalog;
    window.catalogBeforeRevision=catalog.isOnSale('frame_torii');
    await catalog.checkWavePricing({rpc:async()=>({data:'20261129-amimagazin'})});
    await catalog.checkPricing({rpc:async name=>({data:name==='komi_shop_living_revision'?catalog.revision:name==='komi_shop_frame_atelier_revision'?catalog.frameAtelierRevision:catalog.animatedRevision})});
    window.shopFixture={owner:'fixture',store:{owned:[],balance:500},displayName:'Мой профиль',waveReady:true};
    window.renderAniCoinShop=()=>window.KomiShopV3.render(document.querySelector('#mainContainer'),window.shopFixture);
    window.renderAniCoinShop();
  });
}
test('new art, set prices, combined fitting, frame design and motion settings work on desktop and phone',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
  try{
    for(const width of [1440,390,320]){
      const page=await browser.newPage({viewport:{width,height:950},reducedMotion:'no-preference'});
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await mount(page);
      assert.equal(await page.evaluate(()=>window.catalogBeforeRevision),false);
      await page.locator('.sv14-filters summary').click();
      await page.getByLabel('Коллекция').selectOption('festival');
      await page.locator('.sv14-filters summary').click();
      assert.equal(new URL(page.url()).searchParams.get('shop_collection'),'festival');
      const search=page.getByRole('searchbox');
      await search.fill('тории');
      assert.equal(new URL(page.url()).searchParams.get('shop_collection'),'festival');
      assert.equal(await page.locator('[data-item-id="frame_torii"]').count(),1);
      await page.getByRole('button',{name:'Очистить поиск'}).click();
      assert.equal(await page.locator('[data-item-id="frame_torii"]').count(),1);
      assert.equal(await page.locator('[data-item-id="frame_phoenix"]').count(),0);
      const tile=page.locator('[data-item-id="frame_torii"]');
      await tile.scrollIntoViewIfNeeded();
      await page.mouse.move(0,0);
      await page.locator('[data-item-id="frame_torii"].is-frame-on-screen').waitFor();
      const tileFrame=tile.locator('.komi-store-frame-wave-torii');
      assert.match(await tileFrame.evaluate(node=>getComputedStyle(node,'::before').backgroundImage),/shop-frame-illustrations\/motion\/torii-base\.webp/);
      assert.equal(await tileFrame.evaluate(node=>getComputedStyle(node,'::before').animationName),'none');
      assert.equal(await tile.evaluate(node=>node.matches(':hover,:focus-within')),false);
      assert.equal(await tileFrame.evaluate(node=>getComputedStyle(node,'::after').animationPlayState),'running');
      assert.equal(await tileFrame.locator('.komi-wave-fx').evaluate(node=>getComputedStyle(node).animationPlayState),'running');
      await page.locator('[data-item-id="frame_torii"] [data-v3-try]').click();
      const liveFrame=page.locator('.sv3-fitting .komi-store-frame-wave-torii');
      assert.equal(await liveFrame.evaluate(node=>getComputedStyle(node,'::after').animationName),'komi-wave-mist');
      assert.equal(await liveFrame.evaluate(node=>getComputedStyle(node,'::after').pointerEvents),'none');
      const lanterns=liveFrame.locator('.komi-wave-fx');
      const legs=await lanterns.evaluate(node=>['::before','::after'].map(part=>{
        const style=getComputedStyle(node,part);
        return [style.animationName,style.animationDelay,style.visibility];
      }));
      assert.deepEqual(legs,[['komi-frame-lantern-swing','0s','visible'],['komi-frame-lantern-swing','-1.25s','visible']]);
      await page.evaluate(()=>{document.documentElement.dataset.komiCosmeticParticles='off';});
      assert.equal(await liveFrame.evaluate(node=>getComputedStyle(node,'::after').visibility),'hidden');
      assert.equal(await lanterns.evaluate(node=>getComputedStyle(node,'::before').visibility),'visible');
      await page.evaluate(()=>{delete document.documentElement.dataset.komiCosmeticParticles;});
      await page.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await liveFrame.evaluate(node=>getComputedStyle(node,'::after').animationName),'none');
      assert.equal(await lanterns.evaluate(node=>getComputedStyle(node,'::before').animationName),'none');
      await page.emulateMedia({reducedMotion:'no-preference'});
      if(width<980)await page.locator('[data-sv14-close]').click();
      await page.locator('[data-wave-open-sets]').click();
      const sets=[['chainsaw',65],['pirate',70],['death',60],['bleach',65],['cyber',60]];
      for(const [id,cost] of sets){
        assert.match(await page.locator('.komi-set-wave-'+id+' .sv15-set-quote').innerText(),new RegExp(cost+' AniCoin'));
      }
      await page.locator('[data-animated-set="anime-cyber"]').click();
      assert.deepEqual(await page.evaluate(()=>window.KomiShopV3.selected()),['frame_night_machine','icon_digital_seal','overlay_cybernetic']);
      assert.equal(await page.locator('.sv3-fitting .komi-wave-synergy.komi-set-wave-cyber').count(),1);
      assert.equal(await page.locator('[data-wave-cursor-zone],.komi-wave-cursor').count(),0);
      if(width<980)await page.locator('[data-sv14-close]').click();
      await page.locator('[data-wave-open-tools]').click();
      await page.locator('[data-wave-frame="rim"]').selectOption('porcelain');
      await page.locator('[data-wave-frame="detail"]').selectOption('wings');
      await page.locator('[data-wave-frame="particles"]').selectOption('stars');
      await page.locator('[data-wave-build]').click();
      assert.equal(await page.locator('.sv3-fitting .komi-wave-design[data-rim="porcelain"][data-detail="wings"]').count(),1);
      if(width<980)await page.locator('[data-sv14-close]').click();
      await page.locator('[data-wave-motion="particles"]').selectOption('off');
      assert.equal(await page.locator('html').getAttribute('data-komi-cosmetic-particles'),'off');
      assert.equal(await page.locator('.sv3-fitting .komi-wave-design').evaluate(node=>getComputedStyle(node,'::after').visibility),'hidden');
      await page.locator('[data-wave-look-name]').fill('Моя рамка');
      await page.locator('[data-wave-save]').click();
      assert.equal(await page.locator('[data-wave-look] option').last().textContent(),'Моя рамка');
      await page.locator('[data-wave-restore]').click();
      assert.equal(await page.locator('.sv3-fitting .komi-wave-design[data-rim="porcelain"]').count(),1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally {await browser.close();}
});

test('the public profile animates separate koi over a fixed pond and portrait',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
  try{
    const page=await browser.newPage({reducedMotion:'no-preference'});
    await mount(page);
    await page.evaluate(()=>{
      window.currentView='profile';
      window.KomiPremium={idForUsername:()=> 'fixture'};
      document.querySelector('#mainContainer').innerHTML=
        '<section id="profile" data-profile-user="fixture"><div class="profile-header-card"><div class="profile-avatar-frame"><div class="profile-avatar-box"></div></div></div></section>';
      window.KomiPremiumStore.setClient({from:()=>({select:()=>({limit:async()=>({
        data:[{user_id:'fixture',frame_id:'frame_golden_koi'}]
      })})})});
    });
    const frame=page.locator('#profile .profile-avatar-frame.komi-store-frame-wave-golden-koi');
    const motion=await frame.evaluate(node=>{
      const layer=node.querySelector('.komi-wave-fx');
      const body=getComputedStyle(node,'::before');
      return [body.animationName,getComputedStyle(layer,'::before').animationName,getComputedStyle(layer,'::after').animationName];
    });
    assert.deepEqual(motion,['none','komi-wave-spin','komi-wave-spin']);
    await page.evaluate(()=>{document.documentElement.dataset.komiCosmeticIntensity='off';});
    assert.equal(await frame.locator('.komi-wave-fx').evaluate(node=>getComputedStyle(node,'::after').animationName),'none');
    assert.match(await frame.locator('.komi-wave-fx').evaluate(node=>getComputedStyle(node,'::after').backgroundImage),/golden-koi-b\.webp/);
  } finally {await browser.close();}
});

test('frame illustrations decode with transparent portrait openings, and every product has the authoritative SQL price',async()=>{
  const migration=fs.readdirSync(path.join(root,'supabase','migrations')).find(f=>f.endsWith('_amimagazin_cosmetics.sql'));
  const sql=fs.readFileSync(path.join(root,'supabase','migrations',migration),'utf8');
  const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
  try{
    const page=await browser.newPage();
    await mount(page);
    const rows=await page.evaluate(async()=>{
      const products=window.KomiShopCatalog.items.filter(p=>p.shopWave);
      const original=products.filter(p=>p.type==='frame').map(p=>p.frameClass.slice('frame-wave-'.length));
      const earlier=['silver-bloom','crimson-sakura','sakura-drift','neon-rift','lunar-crescent','obsidian-crown','spirit-kitsune','fractured-reality','film35','ivy'];
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=1;
      const sample=canvas.getContext('2d',{willReadFrequently:true});
      for(const name of [...original,...earlier]){
        const image=new Image();
        image.src='/assets/shop-frame-illustrations/'+name+'.webp';
        await image.decode();
        if(image.naturalWidth!==360||image.naturalHeight!==360)throw Error('Unexpected dimensions '+image.src);
        sample.clearRect(0,0,1,1);
        sample.drawImage(image,180,180,1,1,0,0,1,1);
        if(sample.getImageData(0,0,1,1).data[3]!==0)throw Error('Opaque portrait opening '+image.src);
      }
      return products.map(p=>[p.id,p.cost,p.tradeable,p.setPiece===true]);
    });
    assert.equal(rows.length,39);
    assert.equal(rows.filter(([id,,,set])=>!set&&id.startsWith('frame_')).length,16);
    assert.equal(rows.filter(([id,,,set])=>!set&&id.startsWith('plate_')).length,4);
    for(const [id,cost,tradeable] of rows)assert.ok(sql.includes("('"+id+"',"+cost+","+tradeable+")"),id);
  } finally {await browser.close();}
});

test('recipient can review, cancel and explicitly confirm a cosmetic exchange',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
  try{
    const page=await browser.newPage({viewport:{width:390,height:820}});
    await mount(page);
    await page.evaluate(()=>{
      const owner='00000000-0000-0000-0000-000000000012',friend='00000000-0000-0000-0000-000000000011';
      window.currentUser={authUserId:owner};
      window.shopFixture={...window.shopFixture,owner,store:{balance:190,owned:['plate_manga_bubble']}};
      window.renderAniCoinShop();
      const row={id:'trade-1',incoming:true,friend,offered:'frame_torii',wanted:'plate_manga_bubble',status:'pending'};
      window.tradeActions=[];
      window._supabase={
        auth:{getSession:async()=>({data:{session:{user:{id:owner},access_token:'fixture'}}})},
        from(table){return {select:()=>table==='komi_friendships'?
          {or:()=>({limit:async()=>({data:[{user_a:friend,user_b:owner}]})})}:
          {in:async()=>({data:[{user_id:friend,display_name:'Друг Komi'}]})}};},
        rpc(name,args){
          if(name==='komi_postcard_gifts')return Promise.resolve({data:{sent:[],received:[]}});
          if(name==='komi_shop_booster')return Promise.resolve({data:null});
          if(name==='komi_trade_suggestions')return {setHeader:async()=>({data:{offered:[],matches:[]}})};
          return {setHeader:async()=>{
            window.tradeActions.push(args.p_action);
            if(args.p_action==='accept')row.status='accepted';
            return {data:args.p_action==='read'?[row]:row};
          }};
        }
      };
      window.KomiShopSocial.mount(document.querySelector('#mainContainer'),{userId:owner,store:window.shopFixture.store});
    });
    await page.getByText('Обмен косметики',{exact:true}).click();
    await page.getByRole('button',{name:'Принять',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Подтвердить обмен'});
    assert.match(await dialog.innerText(),/Ты отдашь «Облачко из манги» и получишь «Врата тории»/);
    await page.keyboard.press('Escape');
    assert.equal(await dialog.count(),0);
    assert.deepEqual(await page.evaluate(()=>window.tradeActions),['read']);
    await page.getByRole('button',{name:'Принять',exact:true}).click();
    await dialog.getByRole('button',{name:'Обменять предметы'}).click();
    await page.waitForFunction(()=>document.querySelector('.sv-wave-trade article small')?.textContent==='Обмен завершён');
    assert.deepEqual(await page.evaluate(()=>window.tradeActions),['read','accept','read']);
  } finally {await browser.close();}
});
