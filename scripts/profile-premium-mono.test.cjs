'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('monochrome profile stylesheet loads last and only restyles profile UI', () => {
  const html = read('index.html');
  const css = read('komi-black-white.css').split('/* KomiAnime profile 2026-11-19')[1];
  assert.ok(/href="\/komi\.production\.css\?v=[A-Za-z0-9._-]+"/.test(html));
  const bundle=read('komi.bundle.css');
  assert.ok(bundle.includes(read('komi-black-white.css').trim()),
    'Premium profile styles must remain in the final CSS bundle');
  assert.doesNotMatch(html, /profile-premium-mono\.css/);
  assert.match(css, /\.komi-media-hub \.komi-profile-v2/);
  assert.doesNotMatch(css, /#(?:ff454f|e5344b|e53935|f00)\b/i);
  assert.doesNotMatch(css, /(?:^|[;{])\s*filter:\s*(?:grayscale|blur)\(/im);
});

test('imported premium showcase reads saved favorites and preserves avatar', () => {
  const app=read('app-main.js'), premium=read('profile-premium.js');
  assert.ok(premium.includes('Object.keys(userFavorites[ctx.username]||{})'));
  assert.ok(premium.includes('favoriteAnime=favoriteIds.map'));
  assert.ok(app.includes('komiSafeUrl(p.avatar)'));
  assert.ok(app.includes('KomiProfileUI.content'));
});

test('public profile route and clipboard URL use the same canonical account handle', async () => {
  const code = read('app-main.js').replace(/\r\n/g,'\n');
  const source = code.match(/        function komiPublicProfileRoute\(handle\) \{[\s\S]*?\n        async function komiCopyProfileLink\(\) \{[\s\S]*?\n        \}/);
  assert.ok(source, 'profile navigation and sharing functions must be present');
  let route = '', copied = '', feedback = '', auth = '';
  const ctx = {
    currentUser: {username:'owner'}, slideInterval:null, currentView:'home',
    profileTargetUser:null, location:{pathname:'/',search:'',hash:'',origin:'https://komianime.online'},
    history:{pushState:(_a,_b,r)=>{route=r}}, render:()=>{},renderHeaderUser:()=>{},
    window:{komiViewedProfileName:'other_user'},
    navigator:{clipboard:{writeText:async t=>{copied=t}}},
    komiStatusFeedback:t=>{feedback=t},
    URL, encodeURIComponent, document:{documentElement:{dataset:{}},getElementById:()=>null},
    openAuthModal:mode=>{auth=mode}, clearInterval:()=>{}
  };
  vm.runInNewContext(source[0], ctx);
  ctx.openProfile('other_user');
  assert.equal(route, '/profile?profile=other_user');
  assert.equal(ctx.profileTargetUser, 'other_user');
  route = '';
  ctx.openProfile('owner');
  assert.equal(route, '/profile');
  ctx.currentUser = null;
  route = '';
  ctx.openProfile();
  assert.equal(auth, 'login');
  assert.equal(route, '');
  ctx.openProfile('other_user');
  assert.equal(route, '/profile?profile=other_user');
  await ctx.komiCopyProfileLink();
  assert.equal(copied, 'https://komianime.online/profile?profile=other_user');
  assert.match(feedback, /скопирована/);
  assert.match(code, /sharedName = new URLSearchParams\(location\.search\)\.get\('profile'\)/);
  assert.match(code, /!new URLSearchParams\(location\.search\)\.get\('profile'\)/);
});

test('CSP action dispatcher explicitly allows profile share, not arbitrary JS', () => {
  const source = read('dynamic-ui-events.js');
  const listeners = {};
  let clicks = 0;
  const sandbox = {
    document:{addEventListener:(type,listener)=>{listeners[type]=listener}},
    komiCopyProfileLink:()=>{clicks++}
  };
  sandbox.globalThis=sandbox;
  vm.runInNewContext(source,sandbox);
  assert.equal(sandbox.KomiDynamicEvents.supports('click','komiCopyProfileLink()'),true);
  assert.equal(sandbox.KomiDynamicEvents.supports('click','fetch("https://evil.example")'),false);
  listeners.click({target:{closest:()=>({getAttribute:()=> 'komiCopyProfileLink()'})}});
  assert.equal(clicks,1);
});

// Regression: legacy base CSS declares an 180px ::after square.
// This overlay must cover the entire animated Premium banner instead.
test('Premium GIF cover gradient overlays the full header, never a corner square', () => {
  const css=read('profile-premium-mono.css');
  const bundle=read('komi.bundle.css');
  const pattern=/#profile\.komi-profile-premium-mono \.profile-header-card::after\{([^}]*)\}/;
  const overlay=css.match(pattern)?.[1];
  assert.ok(overlay,'Premium overlay CSS must be present');
  assert.match(overlay,/width:100%!important;height:100%!important/);
  assert.match(bundle,pattern);
  assert.ok(bundle.includes('width:100%!important;height:100%!important'));
});
