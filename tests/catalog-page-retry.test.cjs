'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../app-main.js'), 'utf8');
const loader = source.slice(source.indexOf('let komiCatalogLoadPending'), source.indexOf('async function saveAnimeToCloud()'));

function fixture(plan, cached = []) {
    const requested = [], backoff = [], signals = [], timers = new Map();
    let sequence = 0;
    const env = {
        AbortController,
        console: {log() {}, error() {}},
        window: {
            scheduler: {yield: () => Promise.resolve()},
            KomiPublicCatalogCache: {read: async () => cached, write() {}},
            requestIdleCallback() {}
        },
        animeList: [], komiCatalogRevision: 0, currentView: 'catalog',
        catalogInitialLoadComplete: false, catalogInitialLoadFailed: false,
        komiCatalogSearchReady: false, komiHomeCatalogReady: false,
        komiHomePreviewCatalog: null, komiCatalogDubsLive: false,
        render() {}, komiRefreshOpenTitleSearch() {}, komiStoreReadyResume() {},
        komiMaybeOpenSeoAnime() {}, updateNotificationsUI() {},
        setTimeout(run, ms) {
            const token = ++sequence;
            if (ms !== 12000) backoff.push(ms);
            timers.set(token, run);
            setImmediate(() => {
                if (timers.delete(token)) run();
            });
            return token;
        },
        clearTimeout(id) { timers.delete(id); },
        _supabase: {from(table) {
            assert.equal(table, 'komi_catalog_cards');
            let cursor, size;
            return {
                select() {return this;},
                gt(column, value) {assert.equal(column, 'shikimori_id'); cursor = value; return this;},
                order() {return this;},
                limit(value) {size = value; return this;},
                abortSignal(signal) {
                    requested.push([cursor, size]);
                    signals.push(signal);
                    const result = plan(cursor, requested.length);
                    return result === 'timeout' ? new Promise(() => {}) : Promise.resolve(result);
                }
            };
        }}
    };
    vm.createContext(env);
    vm.runInContext(loader, env);
    return {env, requested, backoff, signals, timers};
}

const page = (...ids) => ({data: ids.map(id => ({
    shikimori_id: id, updated_at: 'revision-' + id,
    data: {title: 'Title ' + id, komiVerifiedDubMask: id % 3}
})), error: null, status: 200});
const failed = status => ({error: new Error('fixture ' + status), status});

test('a quota response on the first page stops before any continuation or retry', async () => {
    const {env, requested, backoff, timers} = fixture(() => failed(402));
    await env.loadDataFromCloud();
    assert.deepEqual(requested, [[0,48]]);
    assert.deepEqual(backoff, []);
    assert.equal(timers.size, 0);
    assert.equal(env.catalogInitialLoadFailed, true);
    assert.equal(env.komiCatalogSearchReady, false);
});

test('a continuation timeout aborts only its request and resumes without replaying earlier pages', async () => {
    const {env, requested, backoff, signals, timers} = fixture((cursor, n) =>
        cursor === 0 ? page(1) : cursor === 1 ? page(2) : n === 3 ? 'timeout' : cursor === 2 ? page(3) : page());
    const pending = env.loadDataFromCloud();
    assert.strictEqual(env.loadDataFromCloud(), pending);
    await pending;
    assert.deepEqual(requested, [[0,48],[1,1000],[2,1000],[2,1000],[3,1000]]);
    assert.deepEqual(backoff, [2000]);
    assert.equal(signals[2].aborted, true);
    assert.equal(signals[3].aborted, false);
    assert.equal(timers.size, 0);
    assert.equal(env.catalogInitialLoadFailed, false);
    assert.equal(env.komiCatalogSearchReady, true);
    assert.equal(env.komiCatalogDubsLive, true);
    assert.deepEqual(Array.from(env.animeList, row => [row.id, row.title, row.komiVerifiedDubMask]), [
        ['1','Title 1',1], ['2','Title 2',2], ['3','Title 3',0]
    ]);
});

test('transient failures share one bounded retry budget; manual retry may start a fresh scan', async () => {
    let recovered = false;
    const {env, requested, backoff} = fixture((cursor, n) => {
        if (recovered) return cursor === 0 ? page(1, 2, 3) : page();
        if (cursor === 0) return page(1);
        if (cursor === 1 && n === 3) return page(2);
        return failed(503);
    });
    await env.loadDataFromCloud();
    assert.deepEqual(requested.map(x => x[0]), [0,1,1,2,2,2]);
    assert.deepEqual(backoff, [2000,4000,8000]);
    assert.deepEqual(Array.from(env.animeList, row => row.id), ['1','2']);
    assert.equal(env.catalogInitialLoadFailed, true);
    assert.equal(env.komiCatalogSearchReady, false);
    recovered = true;
    await env.loadDataFromCloud();
    assert.deepEqual(requested.slice(-2).map(x => x[0]), [0,3]);
    assert.equal(env.catalogInitialLoadFailed, false);
    assert.equal(env.komiCatalogSearchReady, true);
});

test('permanent errors and nonadvancing cursors do not retry; a complete cached catalog is retained', async () => {
    for (const errorPage of [page(1), failed(403)]) {
        const warm = [{id: '99', title: 'Cached title'}];
        const {env, requested, backoff} = fixture(cursor => cursor === 0 ? page(1) : errorPage, warm);
        await env.loadDataFromCloud();
        assert.deepEqual(requested.map(x => x[0]), [0,1]);
        assert.deepEqual(backoff, []);
        assert.equal(env.catalogInitialLoadFailed, true);
        assert.equal(env.komiCatalogSearchReady, true);
        assert.equal(env.komiCatalogDubsLive, false);
        assert.strictEqual(env.animeList, warm);
    }
});
