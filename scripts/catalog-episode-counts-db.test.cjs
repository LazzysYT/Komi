'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const core=require('../player-core');
const catalog=require('../api/catalog');
const anime=require('../api/anime');
const loadMigration=file=>fs.readFileSync(path.join(__dirname,'../supabase/migrations',file),'utf8');
let PGlite;
try { ({PGlite}=require(process.env.KOMI_TEST_PGLITE||'@electric-sql/pglite')); }
catch(error) { if(process.env.KOMI_TEST_PGLITE||error.code!=='MODULE_NOT_FOUND')throw error; }
const extrasFixture=Array.from({length:68},(_,i)=>({
  title:'Эпизод '+(i+1), season:1, sources:{[i<64?'Kodik':'Озвучка STEPonee']:'https://player.example/episode/'+(i+1)}
}));
const mixedFixture=[
  {season:1, number:'1'}, {season:1, number:'01'}, {season:1, number:'2', supplemental:true},
  {season:2, number:'1'}, {season:2, number:'2', supplemental:true}, {season:2, number:'02', supplemental:false},
  {season:2, number:'03', supplemental:true}, {season:2, number:'4', supplemental:true},
  {season:2, number:'04', supplemental:true}, {season:2, number:'x', supplemental:'true', sources:42}
];
const detail=(id,data)=>({shikimori_id:id,data});
const legacy=detail(5114,{title:'Стальной алхимик: Братство',type:'tv',episodes:extrasFixture});
function response(){
  return {statusCode:200,headers:{},body:'',setHeader(k,v){this.headers[k]=v;},end(str){this.body=str||'';}};
}
test('shared episode inventory agrees with player, and distinguishes unknown, duplicate, film and extras-only',()=>{
  assert.deepEqual(core.episodeInventory(legacy.data,5114),{mainCount:64,extraCount:4});
  assert.deepEqual(core.episodeInventory(legacy.data,1114),{mainCount:68,extraCount:0});
  assert.deepEqual(core.episodeInventory({episodes:extrasFixture.slice(1)},5114),{mainCount:67,extraCount:0});
  assert.deepEqual(core.episodeInventory({episodes:mixedFixture},42),{mainCount:4,extraCount:3});
  assert.deepEqual(core.episodeInventory({mainEpisodeCount:0,extraEpisodeCount:2,episodeCount:2},42),{mainCount:0,extraCount:2});
  assert.deepEqual(core.episodeInventory({episodeCount:'28'},42),{mainCount:28,extraCount:0});
  assert.deepEqual(core.episodeInventory({episodeCount:'2.4'},42),{mainCount:0,extraCount:0});
  assert.deepEqual(core.episodeInventory({episodeCount:true},42),{mainCount:0,extraCount:0});
  assert.deepEqual(core.episodeInventory({episodeCount:10,mainEpisodeCount:-10,extraEpisodeCount:2},42),{mainCount:10,extraCount:0});
  assert.equal(core.episodeCardLabel({mainCount:1,extraCount:0},true),'');
  assert.equal(core.episodeCardLabel({mainCount:0,extraCount:2}),'2 доп.');
  assert.equal(core.episodeCardLabel({mainCount:64,extraCount:4}),'64 сер. + 4 доп.');
});
test('actual SSR catalog and title handlers render the split with no episode fetch per card',async()=>{
  const old=global.fetch;
  const film=detail(20,{title:'Фильм fixture',type:'film',episodes:[{number:1}]});
  const empty=detail(23,{title:'Анонс fixture',type:'movie',episodes:[],episodeCount:12});
  const calls=[];
  global.fetch=async (url)=>{
    const link=new URL(url); calls.push(link);
    return {ok:true,json:async()=>/\/komi_catalog_(?:cards|first_screen)$/.test(link.pathname) ? [
      detail(5114,{title:legacy.data.title,type:'tv',episodeCount:68,mainEpisodeCount:64,extraEpisodeCount:4}),
      detail(20,{title:film.data.title,type:'film',episodeCount:1,mainEpisodeCount:1,extraEpisodeCount:0}),empty
    ] : [new Map([[5114,legacy],[20,film],[23,empty]]).get(Number(link.searchParams.get('shikimori_id')?.slice(3)))]};
  };
  try{
    let res=response(); await catalog({method:'GET',url:'/catalog',query:{}},res);
    assert.equal(res.statusCode,200); assert.equal(calls.length,1);
    assert.match(res.body,/<small>Сериал · 64 сер\. \+ 4 доп\.<\/small>/);
    assert.doesNotMatch(res.body,/<small>Фильм[^<]+сер\./);
    res=response(); await anime({method:'GET',query:{id:'5114'}},res);
    assert.equal(res.statusCode,200); assert.equal(calls.length,2);
    assert.match(res.body,/<p>Доступно серий: 64\. Дополнительных выпусков: 4\.<\/p>/);
    assert.doesNotMatch(res.body,/Доступно серий: 68/);
    assert.match(res.body,/id="komiTitleWatchAction"[^>]*href="\/anime\/5114#player">▷ Смотреть онлайн<\/a>/);
    res=response(); await anime({method:'GET',query:{id:'20'}},res);
    assert.match(res.body,/<p>Фильм доступен\.<\/p>/);
    res=response(); await anime({method:'GET',query:{id:'23'}},res);
    assert.match(res.body,/<p>Фильм пока недоступен\.<\/p>/);
    assert.doesNotMatch(res.body,/Доступно серий: 12/);
  }finally{ global.fetch=old; }
});
test('public warm-cache projection keeps both validated counts but does not persist source rows',()=>{
  const ctx=vm.createContext({window:{KomiPlayerCore:core}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../komi-public-catalog-cache.js'),'utf8'),ctx);
  const [clean]=JSON.parse(JSON.stringify(ctx.window.KomiPublicCatalogCache.project([{
    id:'5114',episodeCount:68,mainEpisodeCount:64,extraEpisodeCount:4,episodes:extrasFixture
  }])));
  assert.deepEqual(clean,{id:'5114',episodeCount:68,mainEpisodeCount:64,extraEpisodeCount:4,episodes:[]});
  assert.equal(ctx.window.KomiPublicCatalogCache.project([{id:1,mainEpisodeCount:64,extraEpisodeCount:-4}])[0].mainEpisodeCount,undefined);
});
test('write-time SQL counts agree with JavaScript and remain readable through both RLS-secured views',
{skip:!PGlite&&'Set KOMI_TEST_PGLITE for local PostgreSQL',timeout:30000},async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon; create role authenticated;
      create table public.anime_catalog (shikimori_id bigint primary key, data jsonb not null, updated_at timestamptz default now(), sync_status text);
      alter table public.anime_catalog enable row level security;
      create policy public_titles on public.anime_catalog for select to anon, authenticated using (shikimori_id <> 1114);
      grant select (shikimori_id,data,updated_at,sync_status) on public.anime_catalog to anon, authenticated;
      create table public.write_notices(id bigint);
      create function public.notice_data_update() returns trigger language plpgsql as 'begin insert into public.write_notices values(new.shikimori_id); return null; end;';
      create trigger notice_data_update after update of data on public.anime_catalog for each row execute function public.notice_data_update();
    `);
    await db.exec(loadMigration('202611090005_catalog_cards.sql'));
    await db.exec(loadMigration('20261130131000_komi_catalog_first_screen.sql'));
    const baseline=[
      [5114,legacy.data],[1114,{episodes:extrasFixture}],
      [42,{episodes:mixedFixture}],[43,{episodes:'bad',episodeCount:20}],
      [44,{episodes:null}],[45,{episodes:[null,4,'bad']}],[46,{episodes:[{number:'9999999999999999999'}]}]
    ];
    for(const [id,data] of baseline){
      await db.query("insert into public.anime_catalog values ($1,$2,'2026-11-30 12:00Z','synced')",[id,data]);
    }
    await db.exec(loadMigration('20261201000000_komi_catalog_episode_counts.sql'));
    async function check(id,data){
      const result=(await db.query('select komi_main_episode_count as "mainCount", komi_extra_episode_count as "extraCount" from public.anime_catalog where shikimori_id=$1',[id])).rows[0];
      assert.deepEqual(result, core.episodeInventory({episodes:data.episodes},id), 'matches player for id '+id);
    }
    for(const [id,data] of baseline) await check(id,data);
    assert.equal((await db.query('select count(*)::integer n from public.write_notices')).rows[0].n,0,'backfill does not trigger unrelated data-update notifications');
    assert.equal((await db.query("select count(*)::integer n from public.anime_catalog where updated_at <> '2026-11-30 12:00Z'")).rows[0].n,0);
    await db.exec('set role anon');
    for(const view of ['komi_catalog_cards','komi_catalog_first_screen']){
      const {rows}=await db.query('select data from public.'+view+' where shikimori_id=5114');
      assert.deepEqual(rows.map(({data:d})=>[d.episodeCount,d.mainEpisodeCount,d.extraEpisodeCount,d.episodes]),[[68,64,4,undefined]]);
      assert.equal((await db.query('select * from public.'+view+' where shikimori_id=1114')).rows.length,0,'security invoker preserves underlying RLS');
    }
    await assert.rejects(db.exec('update public.anime_catalog set komi_main_episode_count=999 where shikimori_id=5114'),/permission denied/);
    await db.exec('reset role');
    const changed={episodes:extrasFixture.slice(0,67)};
    await db.query('update public.anime_catalog set data=$2 where shikimori_id=$1',[5114,changed]);
    await check(5114,changed);
    await db.exec('update public.anime_catalog set komi_main_episode_count=999 where shikimori_id=5114');
    await check(5114,changed);
    await db.query('insert into public.anime_catalog (shikimori_id,data) values($1,$2)',[92,{episodes:mixedFixture}]);
    await check(92,{episodes:mixedFixture});
    await db.exec('create schema komi_private');
    await db.exec(loadMigration('20261201000100_komi_catalog_verified_dubs.sql'));
    await db.query("update public.anime_catalog set data=$2 where shikimori_id=$1",[5114,legacy.data]);
    await db.exec('set role anon');
    for(const view of ['komi_catalog_cards','komi_catalog_first_screen']){
      const {rows}=await db.query('select data from public.'+view+' where shikimori_id=5114');
      assert.deepEqual(rows.map(({data:d})=>[d.mainEpisodeCount,d.extraEpisodeCount,d.komiVerifiedDubMask,d.episodes]),
        [[64,4,0,undefined]], 'both staged migrations compose behind the public invoker view');
    }
    await db.exec('reset role');
  }finally{ await db.close(); }
});
