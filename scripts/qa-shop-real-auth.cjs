'use strict';
// Verify real GoTrue identities and PostgREST purchase RPCs against a throwaway
// Supabase CLI stack. This test does not load, unlock or modify the live shop UI.
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');

const api = process.env.KOMI_SHOP_QA_API;
const anon = process.env.KOMI_SHOP_QA_ANON;
const admin = process.env.KOMI_SHOP_QA_ADMIN;
assert.equal(api, 'http://127.0.0.1:54321', 'Refusing non-disposable Supabase gateway');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted', 'Use a fresh GitHub-hosted runner');
assert.ok(anon && admin && anon !== admin, 'Missing distinct disposable stack credentials');

async function request(pathname, {key = anon, jwt = key, body, method = body === undefined ? 'GET' : 'POST'} = {}) {
  const url = new URL(pathname, api);
  assert.equal(url.origin, api, 'Refusing outbound API request');
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10_000), redirect: 'error', method,
    headers: {apikey: key, authorization: 'Bearer ' + jwt, 'content-type': 'application/json'},
    ...(body === undefined ? {} : {body: JSON.stringify(body)})
  });
  const raw = await response.text();
  return {status: response.status, ok: response.ok, data: raw ? JSON.parse(raw) : null};
}

function checked(response, label) {
  assert.ok(response.ok, label + ' HTTP ' + response.status + (response.data?.code ? ' (' + response.data.code + ')' : ''));
  return response.data;
}

async function account(tag) {
  const username = 'qa-shop-' + tag + '-' + randomUUID().slice(0, 8);
  const email = username + '@example.test';
  const password = randomUUID() + '!Qa93';
  const response = checked(await request('/auth/v1/admin/users', {key: admin, body: {
    email, password, email_confirm: true, user_metadata: {username}
  }}), 'Create disposable Auth user');
  const login = checked(await request('/auth/v1/token?grant_type=password', {body: {email, password}}), 'Password login');
  assert.equal(login.user.id, response.id);
  assert.ok(typeof login.access_token === 'string' && login.access_token.length > 10, 'Expected a real Auth session');
  return {id: response.id, jwt: login.access_token};
}

function rpc(name, body, jwt) {
  return request('/rest/v1/rpc/' + name, {body, jwt});
}

async function state(session) {
  return checked(await rpc('komi_premium_store', {p_action: 'read', p_item: null}, session.jwt), 'Read private inventory');
}

async function applyAndCheck() {
  const buyer = await account('buyer');
  const other = await account('other');
  assert.notEqual(buyer.id, other.id);
  await checked(await request('/rest/v1/komi_anicoin_wallets', {key: admin, body: [
    {user_id: buyer.id, balance: 200}, {user_id: other.id, balance: 80}
  ]}), 'Seed isolated wallets');

  const buyerBefore = await state(buyer);
  const otherBefore = await state(other);
  assert.deepEqual({balance: buyerBefore.balance, owned: buyerBefore.owned}, {balance: 200, owned: []});
  assert.deepEqual({balance: otherBefore.balance, owned: otherBefore.owned}, {balance: 80, owned: []});

  const items = ['name_sunset_credits', 'plate_editor_note']; // 15 + 10 in the canonical editions migration
  const anonymous = await rpc('komi_shop_cart_buy_equip', {p_items: items});
  assert.equal(anonymous.ok, false, 'Unauthenticated checkout must not succeed');
  assert.ok([401, 403].includes(anonymous.status), 'Checkout should explicitly fail guest permissions');
  assert.equal(anonymous.data?.code, '42501', 'Checkout was not denied by the verified privilege check');

  const wrongOwner = await rpc('komi_premium_store', {p_action: 'equip', p_item: items[0]}, other.jwt);
  assert.equal(wrongOwner.status, 403, 'A signed-in user must not equip an item they do not own');
  assert.equal(wrongOwner.data?.code, '42501');

  // Two concurrent submissions of exactly the same cart must charge only once.
  // There is no retry; both responses and persistent storage must agree.
  const receipts = await Promise.all([1, 2].map(async () =>
    checked(await rpc('komi_shop_cart_buy_equip', {p_items: items}, buyer.jwt), 'Checkout')));
  assert.deepEqual(receipts.map(result => result.spent).sort((a, b) => a - b), [0, 25]);
  for (const receipt of receipts) {
    assert.equal(receipt.balance, 175);
    assert.equal(receipt.name_id, items[0]);
    assert.equal(receipt.plate_id, items[1]);
    assert.deepEqual([...receipt.owned].sort(), [...items].sort());
  }
  const saved = await state(buyer);
  assert.equal(saved.balance, 175);
  assert.equal(saved.name_id, items[0]);
  assert.equal(saved.plate_id, items[1]);
  assert.deepEqual([...saved.owned].sort(), [...items].sort());

  const otherAfter = await state(other);
  assert.deepEqual(otherAfter, otherBefore, 'Buyer checkout must not change the other account');
  const buyerWalletPath = '/rest/v1/komi_anicoin_wallets?select=balance&user_id=eq.' + encodeURIComponent(buyer.id);
  const adminRead = checked(await request(buyerWalletPath, {key: admin}), 'Read fixture balance as local service');
  assert.deepEqual(adminRead, [{balance: 175}], 'Wallet persisted one debit');
  const unrelatedRead = await request(buyerWalletPath, {jwt: other.jwt});
  if (unrelatedRead.ok) assert.deepEqual(unrelatedRead.data, [], 'An unrelated identity cannot read the buyer wallet');
  else {
    assert.equal(unrelatedRead.status, 403, 'Wallet should explicitly deny a foreign identity');
    assert.equal(unrelatedRead.data?.code, '42501');
  }
  console.log('PASS real isolated Auth, guest checkout denial, purchase/equip, one debit under concurrency, foreign wallet isolation');
}

applyAndCheck().catch(error => {console.error(error.message);process.exitCode = 1;});
