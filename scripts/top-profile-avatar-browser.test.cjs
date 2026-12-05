'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); } catch {}

const root = path.resolve(__dirname, '..');
const origin = 'https://komi-top-avatar.test';
const media = 'https://avatars.test/';
const one = '11111111-1111-1111-1111-111111111111';
const two = '22222222-2222-2222-2222-222222222222';

test('top profile button keeps an owner-scoped avatar, refreshes after editing, and falls back safely',
  { skip: !chromium, timeout: 20000 }, async () => {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.KOMI_CHROME || undefined });
    let releaseLate;
    const lateGate = new Promise(resolve => { releaseLate = resolve; });
    let startedLate;
    const lateStarted = new Promise(resolve => { startedLate = resolve; });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.setDefaultTimeout(5000);
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin + '/' === media) {
          if (url.pathname === '/missing.svg') return route.fulfill({ status: 404, body: '' });
          if (url.pathname === '/late.svg') {
            startedLate();
            await lateGate;
          }
          if (url.pathname.endsWith('.gif')) {
            if (url.pathname.endsWith('/bad.gif')) return route.fulfill({status:404,body:''});
            return route.fulfill({contentType:'image/gif',body:Buffer.from(
              'R0lGODlhBAAEAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFwAAACwAAAAABAAEAAAICQABCBxIsCCAgAAh+QQBFwABACwAAAAABAAEAIEAAP8AAAAAAAAAAAAICQABCBxIsCCAgAA7','base64')});
          }
          return route.fulfill({ contentType: 'image/svg+xml', body:
            '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="blue"/></svg>' });
        }
        if (url.origin !== origin || url.pathname.startsWith('/api/')) return route.abort();
        const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
        return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ path: file }) : route.abort();
      });
      await page.goto(origin, { waitUntil: 'load' });
      const button = page.locator('#komiJourneyAccount');
      const hasAvatar = () => button.getAttribute('data-komi-avatar-ready');
      const avatar = () => page.locator('#komiJourneyAccount > .komi-journey-account-avatar');
      const expectSrc = value => page.waitForFunction(url =>
        document.querySelector('#komiJourneyAccount > img')?.getAttribute('src') === url, value);
      assert.equal(await button.getAttribute('aria-label'), 'Профиль');
      assert.equal(await button.locator('.komi-profile-icon').count(), 1);
      assert.equal(await hasAvatar(), null);

      await page.evaluate(({ one, two, media }) => {
        komiCacheVerifiedAvatar(one, media + 'cached.svg');
        komiCacheVerifiedAvatar(two, media + 'other.svg');
        currentUser = { username: 'viewer', authUserId: one };
        renderHeaderUser();
      }, { one, two, media });
      await expectSrc(media + 'cached.svg');
      assert.equal(await button.getAttribute('aria-label'), 'Профиль');
      assert.equal(await hasAvatar(), '');
      assert.equal(await avatar().getAttribute('alt'), '');
      assert.equal(await avatar().getAttribute('referrerpolicy'), 'no-referrer');

      // The ordinary avatar and Studio GIF are separate Supabase records.
      // Exercise the actual Premium refresh and ID-based friend image renderer.
      await page.evaluate(async ({one,two,media}) => {
        window.KomiPremiumThemes=window.KomiPremiumDecor=window.KomiPremiumStore=undefined;
        const friend=document.createElement('img');friend.id='test-public-friend';
        friend.src=media+'other.svg';friend.alt='';
        friend.setAttribute('data-komi-friend-avatar','');
        friend.setAttribute('data-komi-friend-avatar-id',two);
        document.body.append(friend);
        const data=window.avatarFixture={
          komi_profiles:[{user_id:one,username:'viewer'}],
          komi_premium_badges:[{user_id:one},{user_id:two}],komi_premium_rewards:[],
          komi_premium_media:[{user_id:one,avatar_path:one+'/first.gif'},{user_id:two,avatar_path:two+'/friend.gif'}]
        };
        const client={
          auth:{getSession:async()=>({data:{session:{user:{id:one}}}}),onAuthStateChange:()=>({})},
          from:name=>({select:()=>({limit:async()=>({data:data[name]||[],error:null})})}),
          storage:{from:()=>({getPublicUrl:path=>({data:{publicUrl:media+path}})})}
        };
        window.KomiPremium.setClient(client);
        await window.KomiPremium.refreshAfterWrite();
      }, {one,two,media});
      await expectSrc(media+one+'/first.gif');
      assert.equal(await avatar().evaluate(img=>img.naturalWidth),4);
      await page.waitForFunction(url=>{
        const img=document.getElementById('test-public-friend');
        return img?.src===url && img.complete && img.naturalWidth===4;
      },media+two+'/friend.gif');
      await page.evaluate(async ({one})=>{
        window.avatarFixture.komi_premium_media[0].avatar_path=one+'/second.gif';
        await window.KomiPremium.refreshAfterWrite();
      },{one});
      await expectSrc(media+one+'/second.gif');
      await page.emulateMedia({reducedMotion:'reduce'});
      await expectSrc(media+'cached.svg');
      await page.emulateMedia({reducedMotion:'no-preference'});
      await expectSrc(media+one+'/second.gif');
      await page.evaluate(async ({one})=>{
        window.avatarFixture.komi_premium_media[0].avatar_path=one+'/bad.gif';
        await window.KomiPremium.refreshAfterWrite();
      },{one});
      await expectSrc(media+'cached.svg');
      await page.evaluate(async ()=>{
        window.avatarFixture.komi_premium_badges=[];
        await window.KomiPremium.refreshAfterWrite();
      });
      await page.waitForFunction(url=>document.getElementById('test-public-friend')?.src===url,media+'other.svg');

      await button.focus();
      await page.evaluate(url => {
        applySavedKomiProfile('viewer', { display_name: 'Viewer', avatar_url: url });
        renderHeaderUser();
      }, media + 'changed.svg');
      await expectSrc(media + 'changed.svg');
      assert.equal(await button.evaluate(node => node === document.activeElement), true);
      assert.equal(await button.getAttribute('aria-controls'), 'komiQuickAccess');
      await avatar().evaluate(node => { node.dataset.stable = 'true'; });
      await page.evaluate(() => renderHeaderUser());
      assert.equal(await avatar().getAttribute('data-stable'), 'true');

      await page.evaluate(url => {
        applySavedKomiProfile('viewer', { avatar_url: url });
        renderHeaderUser();
      }, media + 'late.svg');
      await lateStarted;
      await page.evaluate(({ two, media }) => {
        currentUser = { username: 'second', authUserId: two };
        userProfiles.second = { avatar: media + 'missing.svg' };
        renderHeaderUser();
      }, { two, media });
      const lateResponse = page.waitForResponse(response => response.url() === media + 'late.svg');
      releaseLate();
      await lateResponse;
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await avatar().count(), 0);
      assert.equal(await hasAvatar(), null);
      assert.equal(await button.locator('.komi-profile-icon').count(), 1);

      await page.evaluate(() => {
        applySavedKomiProfile('second', { avatar_url: 'javascript:alert(1)' });
        renderHeaderUser();
      });
      assert.equal(await avatar().count(), 0);
      await page.evaluate(url => {
        applySavedKomiProfile('second', { avatar_url: url });
        renderHeaderUser();
      }, media + 'other.svg');
      await expectSrc(media + 'other.svg');
      // A failed replacement for the same user must not leave a stale portrait.
      await page.evaluate(url => {
        applySavedKomiProfile('second', { avatar_url: url });
        renderHeaderUser();
      }, media + 'missing.svg?replacement=1');
      await avatar().waitFor({state:'detached'});
      assert.equal(await hasAvatar(), null);
      assert.equal(await button.locator('.komi-profile-icon').isVisible(), true);
      await page.evaluate(url => {
        applySavedKomiProfile('second', { avatar_url: url });
        renderHeaderUser();
      }, media + 'other.svg');
      await expectSrc(media + 'other.svg');
      assert.equal(await button.locator('.komi-profile-icon').isVisible(), false);
      await avatar().click();
      await page.locator('#komiProfileMenuLink').click();
      await page.waitForURL(origin + '/profile');
      await page.evaluate(() => {
        applySavedKomiProfile('second', { avatar_url: null });
        renderHeaderUser();
      });
      await avatar().waitFor({state:'detached'});
      assert.equal(await hasAvatar(), null);
      assert.equal(await page.evaluate(uid => komiReadCachedAvatar(uid), two), '');
      await page.evaluate(() => {
        currentUser = null;
        renderHeaderUser();
      });
      assert.equal(await hasAvatar(), null);
      assert.equal(await button.getAttribute('aria-label'), 'Профиль');
      assert.equal(await button.locator('.komi-profile-icon').count(), 1);
      assert.equal(await avatar().count(), 0);
    } finally {
      releaseLate();
      await browser.close();
    }
  });
