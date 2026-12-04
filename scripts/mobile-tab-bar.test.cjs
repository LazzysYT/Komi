const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const css=fs.readFileSync(path.join(__dirname,'../mono-ui.css'),'utf8');
const script=fs.readFileSync(path.join(__dirname,'../mobile-nav.js'),'utf8');
const handlers=fs.readFileSync(path.join(__dirname,'../static-ui-events.js'),'utf8');
test('primary tabs and the shared header menu preserve section access',()=>{
  for(const label of ['sideHomeBtn','sideCatalogBtn','sideFriendsBtn'])
    assert.match(html,new RegExp('id="'+label+'"'));
  assert.match(html,/class="komi-side-button komi-side-account"/);
  assert.match(html,/<script defer src="\.\/mobile-nav\.js(?:\?v=[\w-]+)?"><\/script>/);
  const menu=html.match(/<details class="komi-hub-tools-menu">[\s\S]*?<\/details>/)?.[0];
  assert.ok(menu);
  assert.doesNotMatch(html,/komiMobileMoreToggle|komiMobileMoreMenu/);
  for(const action of ['shop','collection','watch-party','partners'])
    assert.match(menu,new RegExp('data-komi-click="'+action+'"'));
  const header=html.match(/<header class="komi-hub-overlay"[\s\S]*?<\/header>/)?.[0];
  assert.match(header, /id="komiHeaderNotifications"[^>]*aria-controls="notifDropdown"[^>]*hidden/);
  assert.match(header, /id="komiHeaderAniCoin"[^>]*hidden/);
  assert.doesNotMatch(menu, /id="komiHeader(?:Notifications|AniCoin)"/);
  for(const selector of ['.komi-side-links > :nth-child(3)', '.komi-side-links > :nth-child(6)',
                          '.komi-side-links > :nth-child(7)', '.komi-side-bottom > :first-child'])
    assert.ok(css.includes(selector), 'Missing secondary item hiding selector: '+selector);
  assert.match(css,/@media \(max-width:767px\)/);
  assert.match(css,/env\(safe-area-inset-bottom/);
});
test('the shared modal closes and restores keyboard focus',()=>{
  assert.match(html,/<dialog id="komiQuickAccess"/);
  assert.match(handlers,/quickAccess\.showModal\(\)/);
  assert.match(handlers,/quickAccess\.addEventListener\('cancel'/);
  assert.match(handlers,/quickAccess\.close\(\)/);
  assert.match(handlers,/opener\.focus\(\{preventScroll:true\}\)/);
  assert.match(script,/setAttribute\('aria-current', 'page'\)/);
  assert.doesNotMatch(script,/innerHTML\s*=/);
});
