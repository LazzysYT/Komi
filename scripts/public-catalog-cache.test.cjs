'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'komi-public-catalog-cache.js'),'utf8');
const app=fs.readFileSync(path.join(root,'app-main.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const core=require('../player-core');
const env={window:{KomiPlayerCore:core}};
vm.runInNewContext(src,env);
const cache=env.window.KomiPublicCatalogCache;
test('public catalog snapshot strips sensitive, user-specific and player fields',()=>{
  const original={id:'52991',title:'Anime',year:'2026',genres:['Фэнтези'],
    poster:'https://example.com/poster.jpg',episodeCount:2,
    user_id:'private',profile:{name:'Private'},watchProgress:123,
    token:'secret',episodes:[{sources:{Kodik:'https://example.com/video'}}]};
  const cards=cache.project([original]);
  assert.equal(cards.length,1);
  assert.equal(cards[0].title,'Anime');
  assert.equal(cards[0].episodes.length,0);
  for(const field of ['user_id','profile','watchProgress','token'])assert.equal(cards[0][field],undefined);
});
test('public cache preserves numeric and legacy-string release metadata without playback data',()=>{
  const release={id:'42',syncStatus:'synced',lastEpisodeAddedAt:'2026-11-25T10:00:00Z',
    nextEpisodeAt:'2026-11-26T10:00:00Z',scheduleSource:'AniList',episodeCount:8,
    lastEpisodeNumber:8,lastEpisodeSeason:'2',nextEpisodeNumber:'9',
    user_id:'private',time:140,duration:1400,source:'https://media.test/private.m3u8',
    episodes:[{season:2,number:8,sources:{Private:'https://media.test/private.m3u8'}}]};
  const saved=cache.project([release])[0];
  assert.equal(saved.lastEpisodeNumber,8);
  assert.equal(saved.lastEpisodeSeason,2);
  assert.equal(saved.nextEpisodeNumber,9);
  assert.equal(saved.nextEpisodeAt,release.nextEpisodeAt);
  assert.equal(saved.lastEpisodeAddedAt,release.lastEpisodeAddedAt);
  assert.equal(saved.syncStatus,'synced');
  assert.equal(saved.scheduleSource,'AniList');
  assert.equal(saved.episodes.length,0);
  for(const field of ['user_id','time','duration','source'])assert.equal(saved[field],undefined);
  assert.ok(!JSON.stringify(saved).includes('private.m3u8'));
  assert.equal(cache.project([{...release,lastEpisodeNumber:'8'}])[0].lastEpisodeNumber,8);
  for(const value of [undefined,null,'',0,-1,1.5,Infinity,{},'8<script>']) {
    assert.equal(cache.project([{...release,lastEpisodeNumber:value}])[0].lastEpisodeNumber,undefined);
  }
});
test('numeric years, legacy date fields, precedence and ranking survive cache projection',()=>{
  const releases=[
    {id:'1',title:'Старая классика',year:2023,shikiRating:9.9},
    {id:'2',title:'Новый релиз',year:2027,shikiRating:7.1},
    {id:'3',title:'Другой новый релиз',aired_on:'2027-01-01',shikiRating:8.2},
    {id:'4',title:'Исторический',airedOn:'2001-03-05'},
    {id:'5',title:'Метки',year:'?',releaseYear:'(2026)',kind:'ona'},
    {id:'6',title:'Приоритет',year:'2018',aired_on:'2027-01-01'},
    {id:'7',title:'Без даты',year:20271},
  ];
  const projected=cache.project(releases);
  assert.deepEqual(Array.from(projected,row=>row.year),['2023','2027','2027','2001','2026','2018',undefined]);
  assert.equal(projected[4].kind,'ona');
  assert.deepEqual(Array.from(cache.project(projected),row=>row.year),Array.from(projected,row=>row.year));
  const first=app.indexOf('function komiSortCatalogByYear(');
  const last=app.indexOf('function komiCatalogPlayable(',first);
  const fixture=vm.createContext({komiAnimeYear:core.titleReleaseYear,releases,projected});
  vm.runInContext(app.slice(first,last),fixture);
  const live=Array.from(vm.runInContext('komiSortCatalogByYear(releases)',fixture),a=>a.id);
  const cached=Array.from(vm.runInContext('komiSortCatalogByYear(projected)',fixture),a=>a.id);
  assert.deepEqual(cached,live);
  assert.deepEqual(live.slice(0,3),['3','2','5']);
});
test('public cache is optional and unavailable storage fails closed',async()=>{
  assert.equal(await cache.read(),null);
  assert.equal(await cache.write([]),false);
  assert.match(html,/komi-public-catalog-cache\.js[^"]*"><\/script>[\s\S]*app-main\.js/);
  assert.match(app,/KomiPublicCatalogCache\.read\(\)/);
  assert.match(app,/KomiPublicCatalogCache\.write\(catalog,saveSnapshot\)/);
  assert.match(app,/if \(!komiHomeCatalogReady/);
});
test('profile index remains account-agnostic and is version invalidated',()=>{
  assert.match(app,/komiProfileAnimeIndexCache\.revision !== komiCatalogRevision/);
  assert.match(app,/new Map\(sharedAnimeIndex\) : sharedAnimeIndex/);
});
