'use strict';
// Real Auth and owner-only PostgREST on a fresh runner, with no hosted credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

const api = process.env.KOMI_QA_API;
const anonKey = process.env.KOMI_QA_ANON;
const adminKey = process.env.KOMI_QA_ADMIN;
assert.equal(api, 'http://127.0.0.1:54321', 'Refusing Supabase unless it is the disposable loopback origin');
assert.ok(anonKey && adminKey, 'Missing disposable stack credentials');
const {chromium} = require('playwright');
const {createClient} = require('@supabase/supabase-js');
const origin = api;
const root = path.resolve(__dirname, '..');
const id = 990007;
const title = 'Кино локальной проверки Komi';
const fixture = {
  id: String(id), title, originalTitle: 'Komi Isolated Catalog', year: 2026, type: 'tv',
  shikiRating: 8.5, genres: ['Фэнтези'], poster: '/anime-artwork.svg',
  episodes: [1, 2, 3].map(number => ({season: 1, number}))
};
const localFetch = (resource, init) => {
  assert.equal(new URL(typeof resource === 'string' || resource instanceof URL ? resource : resource.url).origin, origin,
    'Node SDK attempted a nonlocal request');
  return fetch(resource, {...init, redirect: 'error'});
};
const options = {
  global: {fetch: localFetch}, auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false}
};
const sdk = fs.readFileSync(path.join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js'), 'utf8');
const bundle = sdk + '\n;(()=>{const sdk=window.supabase; window.supabase={...sdk, createClient:(_u,_k,options)=>'
  + 'sdk.createClient(' + JSON.stringify(origin) + ',' + JSON.stringify(anonKey)
  + ', {...options,auth:{...options?.auth,storageKey:"komi-catalog-profile-qa"}})};})();';
const allowedSdk = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0';
const admin = createClient(api, adminKey, options);
const owner = createClient(api, anonKey, options);
const other = createClient(api, anonKey, options);
const documentRoute = new Set(['/', '/catalog', '/profile']);
const fixturePrivateName = 'Только для аккаунта локальной проверки';
const check = (result, label) => {
  if (result.error) throw Error(label + ': ' + result.error.message);
  return result.data;
};
async function testIdentity(client, tag) {
  const email = 'qa_catalog_' + tag + '@example.test';
  const password = randomUUID() + 'Qa9!';
  const made = check(await admin.auth.admin.createUser({email, password, email_confirm: true,
    user_metadata: {username: 'qa_catalog_' + tag}}), 'Create isolated identity');
  const signed = check(await client.auth.signInWithPassword({email, password}), 'Real password login');
  assert.equal(signed.user.id, made.user.id);
  return {email, password, uid: signed.user.id};
}

async function wireContext(context) {
  // The browser origin is the local gateway, which also avoids CORS/PNA. Auth
  // and RLS are real. Only the static site and the pinned CDN distribution of
  // the SDK are served as fixtures. Prevent service workers/WebSockets and
  // refuse redirects from the actual local API rather than forwarding them.
  await context.routeWebSocket(/.*/, ws => ws.close({code: 1008, reason: 'Disabled in isolated QA'}));
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.href === allowedSdk && request.method() === 'GET')
      return route.fulfill({contentType: 'application/javascript', body: bundle});
    if (url.origin !== origin) return route.abort('blockedbyclient');
    if (/^\/(auth|rest)\/v1(?:\/|$)/.test(url.pathname)) {
      const actual = await route.fetch({maxRedirects: 0});
      if (actual.status() >= 300 && actual.status() < 400) {
        // PostgREST may use 304 without a Location; neither should occur in a cold fixture.
        throw Error('Unexpected redirect/status from isolated API: ' + actual.status());
      }
      return route.fulfill({response: actual});
    }
    if (request.method() !== 'GET' || url.pathname.startsWith('/api/')) return route.fulfill({status: 404});
    const file = path.resolve(root, documentRoute.has(url.pathname) ? 'index.html' : url.pathname.slice(1));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
      return route.fulfill({status: 404});
    return route.fulfill({path: file});
  });
}
const responseFor = (method, table, id) => response => {
  const u = new URL(response.url());
  if (u.origin !== origin || u.pathname !== '/rest/v1/' + table || response.request().method() !== method)
    return false;
  return id == null || u.searchParams.get('anime_id') === 'eq.' + id;
};
async function settledPage(page, uid) {
  await page.waitForFunction(uid => typeof currentUser !== 'undefined' && currentUser?.authUserId === uid &&
    komiResumeReadyUid === uid && komiHomeCatalogReady && animeList.some(entry => String(entry.id) === '990007'),
    uid, {timeout: 45000});
  await page.evaluate(async () => {
    await initialCatalogPromise;
    await komiSessionRestoreQueue.catch(() => {});
  });
}
const animeSelector = '[data-komi-anime-id="' + id + '"]';
const counter = (profile, status) => profile.locator('.profile-stat-card')
  .filter({has: profile.locator('.stat-label', {hasText: new RegExp('^' + status + '$')})}).locator('.stat-num');
async function requireCount(profile, status, value) {
  const n = counter(profile, status);
  await n.waitFor();
  assert.equal((await n.textContent()).trim(), String(value), 'Unexpected counter for ' + status);
}
async function row(uid, expected) {
  const record = check(await owner.from('komi_anime_lists').select('status')
    .eq('user_id', uid).eq('anime_id', id).single(), 'Read persisted owner status');
  assert.equal(record.status, expected);
}
async function runBrowser(browser, one, width) {
  check(await owner.from('komi_anime_lists').upsert({user_id: one.uid, anime_id: id, status: 'Смотрю'},
    {onConflict: 'user_id,anime_id'}), 'Start from known server status');
  const mobile = width < 768;
  const context = await browser.newContext({viewport: {width, height: 850}, hasTouch: mobile, isMobile: mobile,
    reducedMotion: 'reduce', serviceWorkers: 'block'});
  try {
    await wireContext(context);
    const catalog = await context.newPage(), profile = await context.newPage();
    const errors = [];
    for (const page of [catalog, profile]) {
      page.setDefaultTimeout(20000);
      page.on('pageerror', error => errors.push(error.message));
    }
    await catalog.goto(origin + '/catalog', {waitUntil: 'domcontentloaded'});
    await catalog.waitForFunction(() => typeof _supabase !== 'undefined' && !!_supabase);
    const login = catalog.waitForResponse(response => response.url().startsWith(origin + '/auth/v1/token?')
      && response.request().method() === 'POST');
    const uid = await catalog.evaluate(async ({email, password}) => {
      const {data, error} = await _supabase.auth.signInWithPassword({email, password});
      if (error) throw Error(error.message);
      return data.user.id;
    }, {email: one.email, password: one.password});
    assert.equal(uid, one.uid);
    assert.ok((await login).ok(), 'Browser performed real password authentication');
    await settledPage(catalog, one.uid);
    await profile.goto(origin + '/profile', {waitUntil: 'domcontentloaded'});
    await settledPage(profile, one.uid);
    await profile.locator('[data-profile-tab="anime"]').click();
    await profile.locator('[data-profile-tab="anime"][aria-pressed="true"]').waitFor();

    const catalogCard = catalog.locator('#komiCatalogGrid > ' + animeSelector);
    const profileCard = profile.locator('[data-komi-profile-card-grid] ' + animeSelector);
    await catalogCard.locator('[data-komi-status-kind="watching"]').waitFor();
    await requireCount(profile, 'Смотрю', 1);
    await requireCount(profile, 'Просмотрено', 0);
    assert.equal(await profileCard.count(), 0);
    const originalDocuments = await Promise.all([catalog, profile].map(async page =>
      page.evaluate(token => { window.__komiQADocument = token; return {token, time: performance.timeOrigin}; }, randomUUID())
    ));

    // Catalog quick action -> real PostgREST mutation -> actual cross-tab
    // storage event -> profile refetch under RLS. No refresh or manually invoking listeners.
    const saved = catalog.waitForResponse(responseFor('POST', 'komi_anime_lists'));
    const profileRead = profile.waitForResponse(responseFor('GET', 'komi_anime_lists', id));
    await catalog.bringToFront();
    await catalogCard.locator('[data-komi-quick-open]').click();
    await catalogCard.getByRole('button', {name: 'Просмотрено', exact: true}).click();
    assert.ok((await saved).ok() && (await profileRead).ok(), 'Real owner write and profile refetch succeeded');
    await catalog.locator('#komiStatusFeedback').getByText('Статус сохранён: Просмотрено', {exact: true}).waitFor();
    await catalogCard.locator('[data-komi-status-kind="completed"]').waitFor();
    await profileCard.waitFor();
    assert.equal(await profileCard.locator('strong').textContent(), title);
    const select = profileCard.locator('select[data-profile-list-status]');
    assert.equal(await select.inputValue(), 'Просмотрено');
    await requireCount(profile, 'Смотрю', 0);
    await requireCount(profile, 'Просмотрено', 1);
    await row(one.uid, 'Просмотрено');

    // Profile can change the same card back, updating the catalog without F5.
    const reverse = profile.waitForResponse(responseFor('POST', 'komi_anime_lists'));
    const catalogRead = catalog.waitForResponse(responseFor('GET', 'komi_anime_lists', id));
    await profile.bringToFront();
    await select.selectOption('В планах');
    assert.ok((await reverse).ok() && (await catalogRead).ok(), 'Real profile write and catalog refetch succeeded');
    await profile.locator('#komiStatusFeedback').getByText('Статус сохранён: В планах', {exact: true}).waitFor();
    await profileCard.waitFor({state: 'detached'});
    await catalogCard.locator('[data-komi-status-kind="planned"]').waitFor();
    await requireCount(profile, 'В планах', 1);
    await requireCount(profile, 'Просмотрено', 0);
    await row(one.uid, 'В планах');

    for (const [index, page] of [catalog, profile].entries()) {
      assert.deepEqual(await page.evaluate(() => ({token: window.__komiQADocument, time: performance.timeOrigin})),
        originalDocuments[index], 'The document must not reload when a list changes');
    }
    assert.deepEqual(errors, [], 'No browser page errors');
    console.log('PASS ' + width + 'px: real catalog → profile → catalog, counters and persisted status without F5');
  } finally { await context.close(); }
}

(async () => {
  const one = await testIdentity(owner, 'owner'), two = await testIdentity(other, 'other');
  assert.notEqual(one.uid, two.uid);
  check(await admin.from('anime_catalog').insert({shikimori_id: id, data: fixture}), 'Seed local public metadata');
  check(await owner.from('komi_watch_progress').insert({
    user_id: one.uid, anime_id: id, season: 1, episode_index: 0, position_seconds: 45, duration_seconds: 100
  }), 'Seed private local progress');
  check(await admin.from('komi_notifications').insert({
    recipient_id: one.uid, kind: 'system', message: fixturePrivateName
  }), 'Seed private local notification');
  const browser = await chromium.launch({headless: true, executablePath: process.env.KOMI_CHROME || undefined});
  try {
    for (const width of [390, 1440]) await runBrowser(browser, one, width);
    for (const table of ['komi_anime_lists', 'komi_watch_progress', 'komi_notifications']) {
      const key = table === 'komi_notifications' ? 'recipient_id' : 'user_id';
      const seeMine = check(await owner.from(table).select(key).eq(key, one.uid), 'Owner control ' + table);
      assert.equal(seeMine.length, 1, 'Ensure a private row really exists');
      const seeForeign = check(await other.from(table).select(key).eq(key, one.uid), 'Owner-only RLS ' + table);
      assert.deepEqual(seeForeign, []);
    }
    console.log('PASS different real Auth identity cannot see private status, progress or notifications');
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
