'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
let PGlite;
try {({PGlite}=require(process.env.KOMI_TEST_PGLITE||'@electric-sql/pglite'));}
catch(e){if(process.env.KOMI_TEST_PGLITE||e.code!=='MODULE_NOT_FOUND')throw e;}
const sql=fs.readFileSync(require.resolve('../supabase/migrations/20261207181500_komi_public_home_feed.sql'),'utf8');
test('real feed migration respects RLS and follows releases without refresh or catalog writes',
 {skip:!PGlite&&'Set KOMI_TEST_PGLITE for local PostgreSQL'},async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon; create role authenticated; create role service_role bypassrls;
 create table public.anime_catalog (shikimori_id bigint primary key,data jsonb not null,sync_status text,
   komi_main_episode_count int,komi_extra_episode_count int, visible boolean,updated_at timestamptz default now());
 alter table public.anime_catalog enable row level security;
 create policy read_public on public.anime_catalog for select to anon,authenticated using (visible);
 grant select (shikimori_id,data,sync_status,komi_main_episode_count,komi_extra_episode_count) on public.anime_catalog to anon,authenticated;
 grant select,insert,update on public.anime_catalog to service_role;
 create view public.komi_catalog_cards with (security_invoker=true) as
 select a.shikimori_id,(a.data-'episodes')||jsonb_build_object(
 'episodeCount',jsonb_array_length(a.data->'episodes'),'syncStatus',a.sync_status,
 'mainEpisodeCount',a.komi_main_episode_count,'extraEpisodeCount',a.komi_extra_episode_count) as data from public.anime_catalog a;
 grant select on public.komi_catalog_cards to anon,authenticated;
 insert into public.anime_catalog(shikimori_id,data,sync_status,komi_main_episode_count,komi_extra_episode_count,visible)
 select i,jsonb_build_object('title','Title '||i,
   'poster','https://cdn.example.org/'||i||'.jpg','year',extract(year from now())::int-(case when i>=10468 then 0 else 1 end),
   'aired_on',extract(year from now())::int||'-11-01','shikiRating',case when i>=10468 then 6+(i%8)/10.0 else 9.2 end,
   'private_marker','must not leave','episodes',jsonb_build_array(jsonb_build_object('private_source','secret')),
   'lastEpisodeAddedAt',case when i>=10465 then to_char(now() at time zone 'UTC'-interval '1 hour','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
   'nextEpisodeAt',case when i>=10470 then to_char(now() at time zone 'UTC'+interval '1 day','YYYY-MM-DD"T"HH24:MI:SS"Z"') end,
   'lastEpisodeNumber',7,'lastEpisodeSeason',2
 ),'synced',1,0,i<>10470 from generate_series(1,10491) i;`);
 await db.exec(sql);
 await db.exec('analyze public.anime_catalog; set role anon;');
 const beforeFix=(await db.query('select * from public.komi_public_home_feed_v1(extract(year from now())::int)')).rows;
 await db.exec('reset role;');
 await db.exec(fs.readFileSync(require.resolve('../supabase/migrations/20261207182500_komi_home_feed_single_projection.sql'),'utf8'));
 await db.exec('set role anon;');
 const query='select * from public.komi_public_home_feed_v1(extract(year from now())::int)';
 const feed=(await db.query(query)).rows;
 const selection=rows=>rows.map(({shikimori_id,shelf,data})=>[shikimori_id,shelf,data.id,data.episodeCount,
   Number(data.shikiRating),data.lastEpisodeNumber,data.lastEpisodeSeason,Date.parse(data.nextEpisodeAt||'')||null]);
 assert.deepEqual(selection(feed),selection(beforeFix));
 const privileges=(await db.query(`select p.prosecdef,has_function_privilege('anon',p.oid,'EXECUTE') as anon_ok
   from pg_proc p where p.oid='public.komi_public_home_feed_v1(integer)'::regprocedure`)).rows[0];
 assert.deepEqual(privileges,{prosecdef:false,anon_ok:true});
 assert.equal(feed.filter(r=>r.shelf==='ranked').length,20);
 assert.ok(feed.filter(r=>r.shelf==='ranked').every(r=>r.shikimori_id>=10468));
 assert.equal(feed.filter(r=>r.shelf==='recent').length,8);
 assert.equal(feed.filter(r=>r.shelf==='calendar').length,21);
 assert.equal(feed.some(r=>r.shikimori_id===10470),false);
 assert.deepEqual(feed.filter(r=>r.shelf==='recent').map(row=>row.shikimori_id),[10465,10466,10467,10468,10469,10471,10472,10473]);
 assert.doesNotMatch(JSON.stringify(feed),/private_marker|private_source|must not leave/);
 await assert.rejects(db.query("update public.anime_catalog set data='{}'"),/permission denied/);
 const yearly=(await db.query('select * from public.komi_public_home_feed_v1((extract(year from now())+1)::int)')).rows;
 assert.ok(yearly.filter(r=>r.shelf==='ranked').every(r=>r.shikimori_id<=20));
 const body=sql.slice(sql.indexOf(' with clock as materialized'),sql.lastIndexOf('$$;')).replaceAll('p_year','extract(year from now())::int');
 const plan=(await db.query('explain (analyze,costs off) '+body)).rows.map(r=>r['QUERY PLAN']).join('\n');
 for(const index of ['komi_home_recent_v1','komi_home_ranked_v1','komi_home_upcoming_v1'])assert.match(plan,new RegExp(index));
 assert.doesNotMatch(plan,/Seq Scan on anime_catalog/);
 await db.exec(`set role service_role;
 update public.anime_catalog set data=data||jsonb_build_object('lastEpisodeAddedAt',
 to_char(now() at time zone 'UTC'-interval '2 minutes','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
 'lastEpisodeNumber',8) where shikimori_id=10491;
 set role anon;`);
 const refreshed=(await db.query(query)).rows.filter(r=>r.shelf==='recent');
 assert.equal(refreshed.find(r=>r.shikimori_id===10491)?.data.lastEpisodeNumber,'8');
 assert.ok(!refreshed.some(r=>r.shikimori_id===10473));
 console.log(plan.match(/Execution Time:.+$/m)?.[0]);
 }finally{await db.close();}
});
