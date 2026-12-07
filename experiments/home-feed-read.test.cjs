'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {PGlite}=require(process.env.KOMI_TEST_PGLITE || '@electric-sql/pglite');
const now=new Date('2026-12-07T16:00:00Z');
const query=`
with recent as materialized (
 select id, last_episode_at from home_feed_lab.public_cards
 where release_verified and last_episode_number is not null
  and last_episode_at between $1::timestamptz - interval '336 hours' and $1::timestamptz
 order by last_episode_at desc,id limit 8
), season as materialized (
 select id,release_quarter,score from home_feed_lab.public_cards
 where release_year=$2::smallint and score > 0 and score <= 10
 order by release_quarter desc,score desc,id limit 20
), fallback as materialized (
 select id,score from home_feed_lab.public_cards
 where release_year is distinct from $2::smallint and score > 0 and score <= 10
 order by score desc,id limit greatest(20-(select count(*) from season),0)
), ranked as (
 select id,1 as priority,release_quarter,score from season
 union all select id,0,0,score from fallback
)
select 'recent' as shelf,c.id,c.title,c.poster,c.last_episode_number,c.last_episode_season,
 row_number() over(order by r.last_episode_at desc,c.id) as ordinal
from recent r join home_feed_lab.public_cards c using(id)
union all
select 'ranked',c.id,c.title,c.poster,null,null,
 row_number() over(order by r.priority desc,r.release_quarter desc,r.score desc,c.id)
from ranked r join home_feed_lab.public_cards c using(id)
order by shelf,ordinal`;
test('anon reads a bounded and index-backed feed; private rows/fields and incorrect releases stay out',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon;');
  await db.exec(fs.readFileSync(path.join(__dirname,'home-feed-read.sql'),'utf8'));
  const parsed=[];
  await db.exec(`insert into home_feed_lab.public_cards
   select i, 'Title '||i, 'https://cdn.example/'||i||'.jpg',
   (case when i>=10470 then 7 else 8 end)+(i%4)*0.1,
   case when i>=10470 then 2026 else 2025 end,
   case when i>=10470 then 4 else 1 end,
   case when i>=10461 then '2026-12-07T15:00:00Z'::timestamptz else null end,
   case when i>=10461 then 8 else null end,2,
   i<>10475, i<>10478, repeat('private-marker',100)
   from generate_series(1,10491) i;
   analyze home_feed_lab.public_cards;`);
  const context=vm.createContext({});
  for(const name of ['player-core.js','home-release-shelves.js','home-discovery.js']){
   vm.runInContext(fs.readFileSync(path.join(__dirname,'..',name),'utf8'),context);
  }
  for (let i=1;i<=10491;i++) if(i!==10478) parsed.push({
   id:String(i),title:'Title '+i,year:i>=10470?2026:2025,airedOn:i>=10470?'2026-10':'2025-01',
   shikiRating:(i>=10470?7:8)+i%4/10,poster:'https://cdn.example/'+i+'.jpg',
   lastEpisodeAddedAt:i>=10461?'2026-12-07T15:00:00Z':'',
   lastEpisodeNumber:i>=10461?8:null,lastEpisodeSeason:2,
   episodeCount:10,syncStatus:i!==10475?'synced':'pending'
  });
  await db.exec('set role anon;');
  await assert.rejects(db.query('select excluded_payload from home_feed_lab.public_cards'),/permission denied/);
  for (const year of [2026,2027,2025]) {
   const fixtureTime=Date.UTC(year,11,7,16);
   const date=year===2026?now:new Date(fixtureTime);
   const {rows}=await db.query(query,[date.toISOString(),year]);
   const recent=rows.filter(row=>row.shelf==='recent');
   const ranked=rows.filter(row=>row.shelf==='ranked');
   const recentIds=new Set(recent.map(row=>String(row.id)));
   const render=scope=>context.KomiHomeDiscovery.render({
    animeList:scope.slice(),now:fixtureTime,year:a=>a.year,type:()=>'',describe:()=>'',artwork:a=>a.poster,genres:()=>'',renderCard:a=>'<article data-rank="'+a.id+'"></article>'
   });
   const ids=markup=>[...markup.matchAll(/data-rank="(\d+)"/g)].map(m=>m[1]);
   assert.deepEqual(ranked.map(row=>String(row.id)).filter(id=>!recentIds.has(id)).slice(0,12),ids(render(parsed)));
   assert.deepEqual(recent.map(row=>[String(row.id),row.last_episode_number,row.last_episode_season]),
    Array.from(context.KomiHomeReleases.selectRecent(parsed,{now:fixtureTime}),a=>[a.id,a.number,a.season]));
   assert.equal(rows.some(row=>String(row.id)==='10478'),false);
   assert.equal(JSON.stringify(rows).includes('private-marker'),false);
   assert.ok(rows.length<=28);
   if(year===2026||year===2027){
    const plan=(await db.query('explain (analyze, buffers, costs off) '+query,[date.toISOString(),year])).rows.map(x=>x['QUERY PLAN']).join('\n');
    assert.match(plan,/Index Scan using recent_home_feed/);
    assert.match(plan,/Index Scan using seasonal_home_feed/);
    if(year===2027) assert.match(plan,/Index Scan using fallback_home_feed/);
    assert.doesNotMatch(plan,/Seq Scan on public_cards/);
    console.log('year=%d count=%d json_bytes=%d %s',year,rows.length,Buffer.byteLength(JSON.stringify(rows)),plan.match(/Execution Time:.+$/m)?.[0]);
   }
  }
 } finally { await db.close(); }
});
