const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const script=fs.readFileSync(path.join(__dirname,'../mobile-nav.js'),'utf8');
const handlers=fs.readFileSync(path.join(__dirname,'../static-ui-events.js'),'utf8');
test('primary tabs and the shared header menu preserve section access',()=>{
  assert.match(html,/<script defer src="\.\/mobile-nav\.js(?:\?v=[\w-]+)?"><\/script>/);
  const menu=html.match(/<dialog id="komiQuickAccess"[\s\S]*?<\/dialog>/)?.[0];
  for(const action of ['random','partners','profile-settings'])
    assert.match(menu,new RegExp('data-komi-click="'+action+'"'));
  for(const route of ['/schedule','/collection','/premium.html'])
    assert.ok(menu.includes('href="'+route+'"'));
  const header=html.match(/<header id="komiMasthead" class="komi-hub-overlay"[\s\S]*?<\/header>/)?.[0];
  const nav=header.match(/<nav class="komi-journey-nav"[\s\S]*?<\/nav>/)?.[0];
  assert.deepEqual([...nav.matchAll(/aria-label="([^"]+)"/g)].map(match=>match[1]),
    ['Основная навигация','Главная','Каталог','Мои списки','Коллекции','Watch Party']);
  assert.match(header, /id="komiHeaderNotifications"[^>]*aria-controls="notifDropdown"/);
  assert.match(header, /id="komiHeaderAniCoin"[^>]*hidden/);
  assert.doesNotMatch(menu, /id="komiHeader(?:Notifications|AniCoin)"/);
  assert.match(menu, /href="\/shop" class="komi-tools-row" data-komi-route="shop"/);
  assert.doesNotMatch(menu, /data-komi-click="shop"/);
  assert.match(menu, /data-komi-click="watch-party"/);
  const dock=header.match(/<nav class="komi-bottom-nav"[\s\S]*?<\/nav>/)?.[0];
  assert.deepEqual([...dock.matchAll(/aria-label="([^"]+)"/g)].map(match=>match[1]),
    ['Основная навигация','Главная','Каталог','Списки','Коллекции','Профиль']);
  assert.equal((dock.match(/<svg /g)||[]).length,5);
  assert.doesNotMatch(html,/<aside class="komi-side-nav/);
});
test('the shared modal closes and restores keyboard focus',()=>{
  assert.match(html,/<dialog id="komiQuickAccess"/);
  assert.match(handlers,/quickAccess\.showModal\(\)/);
  assert.match(handlers,/quickAccess\.addEventListener\('cancel'/);
  assert.match(handlers,/quickAccess\.close\(\)/);
  assert.match(handlers,/trigger\.focus\(\{preventScroll:true\}\)/);
  assert.match(script,/setAttribute\('aria-current','page'\)/);
  assert.doesNotMatch(script,/innerHTML\s*=/);
});
