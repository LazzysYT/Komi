'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const {ukrainianPage,sendPage}=require('../api/_locale');
const {media,translate}=require('../komi-locale');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const origin='https://bilingual.test';

test('static entry points choose the Ukrainian shell before file routing and retain query parameters',()=>{
  const code=require('esbuild').transformSync(fs.readFileSync(path.join(root,'middleware.ts'),'utf8'),{loader:'ts',format:'cjs'}).code;
  const mod={exports:{}};
  require('node:vm').runInNewContext(code,{URL,require,module:mod});
  const {default:route,config}=mod.exports;
  for(const method of ['GET','HEAD']){
    const response=route(new Request(origin+'/',{method}));
    assert.equal(response.headers.get('x-middleware-rewrite'),origin+'/api/home');
  }
  const fallback=(entry,options)=>route(new Request(origin+entry,options)).headers.get('x-middleware-rewrite');
  assert.equal(fallback('/',{method:'POST'}),null);
  for(const query of ['?anime=5114','?watch-party=1','?code=fixture','?ref=fixture'])
    assert.equal(fallback('/'+query),null);
  assert.equal(fallback('/catalog'),null);
  assert.equal(fallback('/',{headers:{cookie:'komi_lang=uk'}}),origin+'/uk-index.html');
  for(const entry of ['/','/index.html','/premium.html']){
    assert.ok(config.matcher.includes(entry));
    const url=origin+entry+'?watch-party=1';
    const expected=origin+(entry==='/'?'/uk-index.html':'/uk-'+entry.slice(1))+'?watch-party=1';
    for(const cookie of ['komi_lang=ru','other_komi_lang=uk','a=1; komi_lang=uk']){
      const response=route(new Request(url,{headers:{cookie}}));
      assert.equal(response.headers.get('x-middleware-rewrite'),cookie.startsWith('a=')?expected:null);
    }
  }
});

test('localized SSR escapes catalog fields and keeps controls, scripts and cookies isolated',async()=>{
  assert.equal(translate('2026 · Сериал · 19 сер.'),'2026 · Серіал · 19 сер.');
  assert.equal(media({title_ua:' Назва ',description_ua:'Опис'}).title,'Назва');
  assert.equal(media({title_ua:null,title:'Русский'}).title,'');
  const source='<html lang="ru"><body><button data-key="Смотрю">Смотрю</button>'+
    '<strong data-komi-uk="&lt;img src=x&gt;">Название</strong><script>const name="Главная"</script></body></html>';
  for(const lang of ['ru','uk']){
    const headers={};
    let out;
    await sendPage({headers:{cookie:'other=uk; komi_lang='+lang}},{setHeader:(k,v)=>headers[k]=v,end:s=>out=s},200,'text/html',source);
    assert.equal(headers.Vary,'Cookie');
    if(lang==='ru'){assert.equal(out,source);continue;}
    assert.equal(headers['Cache-Control'],'private, no-store');
    assert.match(out,/lang="uk"/);
    assert.ok(out.includes('data-key="Смотрю">Дивлюсь'));
    assert.ok(out.includes('&lt;img src=x&gt;</strong>'));
    assert.ok(out.includes('const name="Главная"'));
  }
});

test('RU/UA switching, six-digit wallet, full admin menu and five favorite slots',{timeout:90000},async()=>{
  const browser=await chromium.launch({executablePath:process.env.KOMI_CHROME||undefined});
  try{
    const translated=await ukrainianPage(html);
    for(const width of [320,375,1440]){
      const page=await browser.newPage({viewport:{width,height:720},reducedMotion:'reduce'});
      page.setDefaultTimeout(10000);
      await page.route('**/*',async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin)return route.abort();
        if(url.pathname==='/'){
          const cookie=await route.request().headerValue('cookie');
          return route.fulfill({contentType:'text/html',body:cookie?.includes('komi_lang=uk')?translated:html});
        }
        const file=path.resolve(root,'.'+url.pathname);
        if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.abort();
        return route.fulfill({path:file});
      });
      await page.goto(origin);
      const lang=page.locator('.komi-top-account [data-komi-language]');
      assert.equal(await lang.count(),1);
      assert.equal(await page.locator('#komiQuickAccess [data-komi-language]').count(),0);
      await lang.locator('[data-lang=uk]').click();
      assert.equal(await page.evaluate(()=>localStorage.getItem('komi_lang')),'uk');
      assert.ok((await page.context().cookies()).some(c=>c.name==='komi_lang'&&c.value==='uk'));
      await page.reload();
      assert.equal(await page.locator('html').getAttribute('lang'),'uk');
      assert.equal(await lang.locator('[data-lang=uk]').getAttribute('aria-pressed'),'true');
      await page.evaluate(()=>{
        const wallet=document.getElementById('komiHeaderAniCoin');
        wallet.hidden=false;
        document.getElementById('komiHeaderAniCoinValue').textContent='100 000';
        document.getElementById('komiHeaderNotifications').hidden=false;
        const footer=document.querySelector('.komi-account-footer');
        footer.insertAdjacentHTML('afterbegin','<button class="komi-tools-row" id="adminPanelBtn">Админка</button><button class="komi-tools-row" id="addAnimeBtn">+ Добавить</button>');
        document.getElementById('accountExit').innerHTML='<button class="komi-tools-row">Выйти</button>';
        document.getElementById('userHeaderArea').innerHTML='<div class="user-pill"><span class="komi-header-username">Главная</span></div>';
        document.querySelector('.komi-winter-toggle').hidden=false;
        const fixture=document.createElement('section');
        fixture.id='language-fixture';
        fixture.innerHTML='<select><option value="Смотрю">Смотрю</option></select><strong data-komi-uk="Назва">Название</strong>';
        document.body.append(fixture);
      });
      assert.equal(await page.locator('#language-fixture option').textContent(),'Дивлюсь');
      assert.equal(await page.locator('#language-fixture select').inputValue(),'Смотрю');
      assert.equal(await page.locator('#language-fixture strong').textContent(),'Назва');
      const bounds=await page.locator('.komi-top-account :is([data-lang],#komiHeaderAniCoin,.komi-top-control):visible').evaluateAll(ns=>ns.map(n=>{
        const r=n.getBoundingClientRect();
        return [r.left,r.right];
      }).sort((a,b)=>a[0]-b[0]));
      assert.ok(bounds.every(([x,right],i)=>x>=0&&right<=width+1&&(!i||bounds[i-1][1]<=x+1)),JSON.stringify(bounds));
      await page.locator('#komiJourneyAccount').click();
      const dialog=page.locator('#komiQuickAccess');
      assert.equal(await dialog.locator('.komi-header-username').textContent(),'Главная');
      assert.equal(await dialog.locator('#accountExit button').textContent(),'Вийти');
      const rows=await dialog.locator('.komi-tools-row:visible').evaluateAll(ns=>ns.map(n=>{
        const r=n.getBoundingClientRect();return [r.y,r.bottom,n.textContent.trim()];
      }));
      assert.ok(rows.every(([y,b])=>y>=0&&b<=720),JSON.stringify(rows));
      assert.equal((await dialog.locator('#adminPanelBtn').boundingBox()).y,(await dialog.locator('#addAnimeBtn').boundingBox()).y);
      const sound=await dialog.locator('#komiSoundToggle').boundingBox(), winter=await dialog.locator('.komi-winter-toggle').boundingBox();
      assert.ok(sound.x+sound.width<=winter.x || sound.y+sound.height<=winter.y,JSON.stringify({sound,winter}));
      await page.keyboard.press('Escape');
      await lang.locator('[data-lang=ru]').click();
      assert.equal(await page.locator('#language-fixture strong').textContent(),'Название');
      assert.equal(await page.locator('#language-fixture option').textContent(),'Смотрю');
      assert.equal(await page.locator('#komiQuickAccessTitle').textContent(),'Аккаунт');
      const count=await page.evaluate(()=>{
        userFavorites['bento-fixture']={};
        const template=document.createElement('template');
        template.innerHTML=KomiProfileUI.favoriteShowcase({username:'bento-fixture',isMe:true,profileAnimeById:new Map()});
        return template.content.querySelectorAll('.profile-empty-slot[data-profile-add-favorite]').length;
      });
      assert.equal(count,5);
      await page.close();
    }
  }finally{await browser.close();}
});
