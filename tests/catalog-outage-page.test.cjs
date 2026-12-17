'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const catalogPage = require('../api/catalog');
const animePage = require('../api/anime');

async function invoke(handler, method = 'GET', query = {}, url = '/catalog') {
  const headers = new Map();
  const res = { setHeader: (key, value) => headers.set(key.toLowerCase(), value),
    end: body => { res.body = body; } };
  await handler({ method, query, url, headers: {} }, res);
  return { status: res.statusCode, body: res.body, headers };
}

test('catalog and title failures give visitors a route to the independent catalog', async t => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response('exceed_egress_quota', { status: 402 }));
  t.mock.method(console, 'error', () => {});
  for (const [handler, query, url] of [
    [catalogPage, {}, '/catalog'],
    [animePage, { id: '58426', autoplay: '1' }, '/anime/58426?autoplay=1']
  ]) {
    const page = await invoke(handler, 'GET', query, url);
    assert.equal(page.status, 503);
    assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(page.headers.get('x-robots-tag'), 'noindex');
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.equal(page.headers.get('retry-after'), '120');
    assert.equal(page.headers.has('location'), false);
    assert.match(page.body, /href="\/catalog-reserve\/"[^>]*>Открыть резервный каталог/);
    assert.doesNotMatch(page.body, /<script|exceed_egress_quota/);
    const head = await invoke(handler, 'HEAD', query, url);
    assert.equal(head.status, 503);
    assert.equal(head.body, '');
  }
  assert.equal(upstream.mock.callCount(), 4);
});

test('voice lookups preserve their existing response type on upstream failure', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 402 }));
  t.mock.method(console, 'error', () => {});
  const page = await invoke(animePage, 'GET', { id: '58426', voices: '1' });
  assert.equal(page.status, 503);
  assert.equal(page.headers.get('content-type'), 'text/plain; charset=utf-8');
});

test('valid 200s and missing-title 404s do not enter fallback', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(JSON.stringify(
    String(url).includes('/anime_catalog?') ? [] : [{shikimori_id:58426,data:{title:'Нокотан'}}]
  )));
  const catalog = await invoke(catalogPage);
  assert.equal(catalog.status,200);
  assert.match(catalog.body,/\/anime\/58426/);
  const anime = await invoke(animePage,'GET',{id:'58426'});
  assert.equal(anime.status,404);
});
