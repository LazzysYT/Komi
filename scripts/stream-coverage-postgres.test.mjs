import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';

const pglitePath = process.env.KOMI_TEST_PGLITE;
test('catalogue releases enqueue atomically and stream languages stay canonical', {skip:!pglitePath}, async () => {
  const {PGlite} = await import(pathToFileURL(pglitePath).href);
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create table public.anime_catalog(shikimori_id bigint primary key,data jsonb);
      create table public.komi_watch_progress(anime_id bigint,updated_at timestamptz,position_seconds numeric);
      grant select on public.anime_catalog to service_role;
      grant select on public.komi_watch_progress to service_role;
      insert into public.anime_catalog values(42,'{"title":"Catalog","episodes":[{"season":1,"number":1}]}');`);
    for (const name of [
      '20261212144238_anime_streams.sql','20261212210241_protect_self_hosted_streams.sql',
      '20261212213057_publish_self_hosted_episode.sql','20261212225610_stream_season_priority_queue.sql',
      '20261212233620_dub_rotation.sql','20261213151310_player_coverage_and_languages.sql',
      '20261213162940_seed_popular_stream_requests.sql',
      '20261213163154_optimize_stream_queue_seeding.sql',
      '20261213230000_external_hls_resolution.sql','20261214082123_append_direct_voices.sql',
    ]) await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
    await db.exec(`set role anon;
      select public.request_rendered_anime_streams(array[42,42,999]);
      select public.request_rendered_anime_streams(array[42]);`);
    await assert.rejects(db.query('select * from public.stream_resolution_jobs'),/permission denied/);
    await db.exec('reset role;');
    assert.deepEqual((await db.query('select shikimori_id,requests_count,priority from public.stream_priority_queue')).rows,
      [{shikimori_id:42,requests_count:1,priority:'viewer'}]);
    await db.exec(`update public.anime_catalog set data=data||'{"episodes":[{"number":1},{"number":2}]}' where shikimori_id=42;
      insert into public.anime_catalog values(43,'{"title":"New"}');`);
    const jobs = (await db.query('select * from public.stream_resolution_due()')).rows;
    assert.deepEqual(jobs.map(job => job.anime_id),[42,43]);
    await db.exec(`update public.stream_priority_queue set retry_at=now() where shikimori_id=42;
      update public.stream_priority_queue set requests_count=20,priority='viewer',retry_at=null where shikimori_id=43;`);
    assert.equal((await db.query('select * from public.claim_stream_request()')).rows[0].shikimori_id,42);
    const episode = (number,source_type) => ({
      anime_id:42,shikimori_id:42,episode_number:number,source_type,master_m3u8_url:'https://example.com/master.m3u8',
    });
    await db.query('select public.publish_self_hosted_episode($1,$2,$3)',[
      episode(1,'self_hosted'),[{studio_name:'Amanogawa',lang:'ukr',is_default:true}],
      [{label:'Українські',ass_url:'https://example.com/subs.ass',lang:'UA'}],
    ]);
    assert.equal((await db.query("select public.publish_anime_episode($1,'[]') as id",[episode(1,'anilibria')])).rows[0].id,null);
    assert.deepEqual((await db.query('select lang from public.episode_voices union all select lang from public.episode_subtitles')).rows,
      [{lang:'uk'},{lang:'uk'}]);
    await db.query("select public.publish_anime_episode($1,'[]')",[episode(2,'anilibria')]);
    await db.exec("select public.finish_stream_resolution(anime_id,touched_at) from public.stream_resolution_jobs where anime_id=42");
    assert.deepEqual((await db.query('select anime_id from public.stream_resolution_jobs')).rows,[{anime_id:43}]);
    await db.exec(`insert into public.anime_catalog values(44,'{"title":"Popular"}');
      delete from public.stream_priority_queue where shikimori_id=44;
      update public.stream_priority_queue set status='completed' where shikimori_id=42;
      insert into public.komi_watch_progress values(44,now(),40);
      set role service_role;`);
    assert.deepEqual((await db.query('select * from public.seed_popular_stream_requests(array[42]::bigint[])')).rows,
      [{popular_count:1,featured_count:1}]);
    assert.equal((await db.query('select * from public.claim_stream_request()')).rows[0].shikimori_id,42);
    assert.deepEqual((await db.query('select * from public.seed_popular_stream_requests()')).rows,
      [{popular_count:0,featured_count:0}]);
    await db.exec('reset role');
    const add=(n,lang)=>db.query("select public.append_direct_voice(42,$1,'https://cdn.example.com/v.m3u8',$2,$3) as ok",[n,lang==='uk'?'Melvoice':'RU',lang]);
    assert.equal((await add(1,'ru')).rows[0].ok,false);
    assert.equal((await add(3,'ru')).rows[0].ok,true);
    assert.equal((await add(3,'uk')).rows[0].ok,true);
    assert.equal((await add(3,'uk')).rows[0].ok,false);
    assert.equal((await db.query("select public.publish_anime_episode($1,'[]') as id",[episode(3,'anilibria')])).rows[0].id,null);
    assert.deepEqual((await db.query("select lang,is_default from episode_voices v join anime_episodes e on e.id=v.episode_id where episode_number=3 order by lang")).rows,
      [{lang:'ru',is_default:true},{lang:'uk',is_default:false}]);
  } finally {
    await db.close();
  }
});
