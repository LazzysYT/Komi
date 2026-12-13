import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProviderReader, syncAnimeStreams } from './sync-anime-streams.mjs';

function fixtureWorker() {
  const rows = new Map([['501/2', {
    episode_number: 2, source_type: 'self_hosted', master_m3u8_url: null,
    episode_voices: [{studio_name: 'Original', lang: 'ja', is_default: true}],
  }]]);
  const objects = new Set();
  const worker = {
    bucket: 'test-bucket',
    supabase: {
      from(table) {
        return { select: () => ({ eq: (_field, id) => {
          if (table === 'anime_catalog') return { maybeSingle: async () => ({data: {shikimori_id: id}}) };
          return { data: [...rows.entries()].filter(([key]) => key.startsWith(id + '/')).map(([,row]) => row) };
        } }) };
      },
      async rpc(name, {p_episode, p_voices} = {}) {
        if (name === 'stream_catalog_metadata') return {data:[]};
        assert.equal(name, 'publish_anime_episode');
        const key = `${p_episode.anime_id}/${p_episode.episode_number}`;
        assert.notEqual(rows.get(key)?.source_type, 'self_hosted');
        rows.set(key, {...p_episode, episode_voices: p_voices});
        return {data: key};
      },
      storage: {
        async getBucket() { return { data: {public: true} }; },
        from: () => ({
          getPublicUrl: path => ({ data: {publicUrl: 'https://media.example/' + path} }),
          upload: async path => {
            assert.ok(!objects.has(path), 'unchanged versions must not be uploaded again');
            objects.add(path);
            return {};
          },
        }),
      },
    },
  };
  return {worker, rows, objects};
}

const release = (id, shikimoriId) => ({ id, shikimori: {id: shikimoriId} });
const episode = (ordinal) => ({
  ordinal, hls_720: `https://source.example/${ordinal}.m3u8`, opening: {start: 5, stop: 27},
});

test('catalogue jobs resolve an exact provider title outside the recent release window', async () => {
  const {worker,rows} = fixtureWorker();
  const publish = worker.supabase.rpc;
  const job = {anime_id:803,names:['Title without streams'],touched_at:'2026-12-13T12:00:00Z'};
  let finished = false;
  worker.supabase.rpc = async (name,args) => {
    if (name==='stream_resolution_due') return {data:[job]};
    if (name==='finish_stream_resolution') {
      assert.deepEqual(args,{p_anime_id:803,p_touched_at:job.touched_at});
      assert.ok(rows.has('803/1'));
      finished = true;
      return {};
    }
    return publish(name,args);
  };
  const getJson = async (_base,route,query) => {
    if (route==='anime/releases/latest') return [];
    if (route==='app/search/releases') {
      assert.deepEqual(query,{query:job.names[0]});
      return [release(11,301),release(22,803)];
    }
    assert.equal(route,'anime/releases/22');
    return {episodes:[episode(1)]};
  };
  assert.equal((await syncAnimeStreams(worker,{getJson,resolveNew:true})).published,1);
  assert.ok(finished);
});

test('full catalog visits every page without the backfill ranking and skips distribution-blocked releases', async () => {
  const {worker} = fixtureWorker();
  const requests = [];
  const getJson = async (_base, route, query) => {
    if (route === 'anime/catalog/releases') {
      assert.deepEqual(query,{page:query.page});
      requests.push(query.page);
      return {data:[{...release(11,501),is_blocked_by_copyrights:true},release(20 + query.page,502 + query.page)],
        meta:{pagination:{total_pages:3}}};
    }
    requests.push(route);
    assert.notEqual(route,'anime/releases/11');
    return {episodes:[episode(1)]};
  };
  const summary = await syncAnimeStreams(worker,{getJson,fullCatalog:true});
  assert.equal(summary.published,3);
  assert.deepEqual(requests,[1,'anime/releases/21',2,'anime/releases/22',3,'anime/releases/23']);
});

test('the default run only reads the recent release window and its episode details', async () => {
  const {worker} = fixtureWorker();
  const requests = [];
  const getJson = async (_base, route, query) => {
    requests.push(route);
    if (route === 'anime/releases/latest') {
      assert.ok(query.limit > 0 && query.limit <= 25);
      return [release(11, 501)];
    }
    return {...release(11, 501), episodes: [episode(1)]};
  };
  assert.equal((await syncAnimeStreams(worker, {getJson})).published, 1);
  assert.deepEqual(requests, ['anime/releases/latest', 'anime/releases/11']);
});

test('backfill paginates the ratings catalog, skips repeated releases and preserves reserved streams', async () => {
  const {worker, rows, objects} = fixtureWorker();
  const requests = [];
  const getJson = async (_base, route, query) => {
    if (route === 'anime/catalog/releases') {
      assert.equal(query['f[sorting]'], 'RATING_DESC');
      requests.push(query.page);
      return {data: query.page === 1 ? [release(11, 501)] : [release(11, 501), release(22, 502)],
        meta: {pagination: {total_pages: 2}}};
    }
    requests.push(route);
    if (route.endsWith('/11')) return {...release(11, 501), episodes: [episode(1), episode(2)]};
    return {...release(22, 502), episodes: [episode(1)]};
  };
  assert.deepEqual(await syncAnimeStreams(worker, {pages: 3, getJson}),
    {matched: 2, published: 2, unchanged: 0, protected: 1});
  assert.deepEqual(requests, [1, 'anime/releases/11', 2, 'anime/releases/22']);
  assert.deepEqual(await syncAnimeStreams(worker, {pages: 2, getJson}),
    {matched: 2, published: 0, unchanged: 2, protected: 1});
  assert.equal(objects.size, 2);
  assert.equal(rows.size, 3);
  assert.equal(rows.get('501/2').master_m3u8_url, null);
  assert.equal(rows.get('501/2').episode_voices[0].studio_name, 'Original');
});

test('the paced reader honors Retry-After, retries network errors, then resumes 400–600 ms spacing', async () => {
  let attempts = 0;
  const waits = [];
  const read = createProviderReader({
    pace: true,
    wait: async ms => waits.push(ms),
    request: async () => {
      attempts++;
      if (attempts === 1) return new Response(null, {status: 429, headers: {'Retry-After': '2'}});
      if (attempts === 2) throw new TypeError('network disconnected');
      return Response.json({ok: true});
    },
  });
  await read('https://provider.example/', 'catalog');
  await read('https://provider.example/', 'details');
  assert.equal(attempts, 4);
  assert.equal(waits[0], 2000);
  assert.ok(waits[1] >= 1500 && waits[1] <= 1750);
  assert.ok(waits[2] >= 400 && waits[2] <= 600);
});
