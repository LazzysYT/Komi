'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const snapshot=require('../komi-home-snapshot.js');
const app=fs.readFileSync(path.join(__dirname,'../app-main.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const year=a=>String(a.year);
const type=a=>a.type;
const make=(i,y,score)=>({
  id:String(i),title:'Title '+i,poster:'https://cdn.example.org/'+i+'.jpg',
  banner:'https://cdn.example.org/'+i+'-banner.jpg',year:String(y),
  shikiRating:score,genre:'Экшен',genres:['Экшен'],
  desc:'Safe preview',type:'Сериал',episodeCount:12,
  lastEpisodeAddedAt:new Date(Date.now()-i*1000).toISOString(),
  user_id:'should-never-be-cached',privateProgress:'never'
});
test('complete preview selects latest featured titles, not the first 48 low-ID rows',()=>{
  const first=Array.from({length:48},(_,i)=>make(i+1,2007,7));
  const rest=Array.from({length:90},(_,i)=>make(i+49,2026,8+i/100));
  const full=[...first,...rest];
  const featured=items=>[...items].filter(a=>a.poster).sort((a,b)=>
    Number(year(b))-Number(year(a)) || Number(b.shikiRating)-Number(a.shikiRating))
    .slice(0,5).map(a=>String(a.id));
  const result=snapshot.sample(full,year,type);
  assert.deepEqual(featured(result),featured(full));
  assert.notDeepEqual(featured(first),featured(full));
  assert.ok(result.length>=5&&result.length<=150);
  for(const card of result){
    assert.equal(card.episodes.length,0);
    assert.equal('user_id' in card,false);
    assert.equal('privateProgress' in card,false);
  }
});
test('featured carousel excludes unrated future releases and missing episode titles',()=>{
  const items=[
    ...Array.from({length:7},(_,i)=>make(i+1,2026,8+i/10)),
    make(88,2027,9.9),make(89,2026,0)
  ];
  items[7].episodeCount=0;
  items[8].episodeCount=0;
  const selected=snapshot.featured(items,year,new Date('2026-11-20').valueOf());
  assert.equal(selected.length,5);
  assert.ok(selected.every(a=>Number(a.year)<=2026 && Number(a.shikiRating)>0 && a.episodeCount>0));
  const cached=snapshot.sample(items,year,type,new Date('2026-11-20').valueOf());
  assert.deepEqual(snapshot.featured(cached,year,new Date('2026-11-20').valueOf()).map(a=>a.id),
    selected.map(a=>a.id));
});
test('hero artwork keeps a visible fallback and preloads before first replacement',()=>{
  const home=fs.readFileSync(path.join(__dirname,'../home-discovery.js'),'utf8');
  const art=fs.readFileSync(path.join(__dirname,'../hero-hd-art.js'),'utf8');
  const css=fs.readFileSync(path.join(__dirname,'../komi-media-hub.css'),'utf8');
  assert.match(home,/KomiHomeSnapshot\.featured/);
  assert.match(art,/slide\.classList\.toggle\('komi-art-ready', true\)/);
  assert.match(css,/\.hero-slide\.komi-art-ready \.komi-hub-hero-art/);
  assert.match(css,/url\("\/anime-artwork\.svg"\)/);
  assert.match(app,/komiHomeHeroMayPaint\(homeMarkup, container\)/);
  assert.match(app,/image\.decode\(\)/);
});
test('public preview cache can be read immediately but expires and fails closed',()=>{
  const original=globalThis.localStorage;
  const map=new Map();
  globalThis.localStorage={getItem:key=>map.get(key)||null,setItem:(key,value)=>map.set(key,String(value))};
  try{
    const catalog=Array.from({length:80},(_,i)=>make(i+1,i>=48?2026:2007,8));
    snapshot.write(catalog,year,type);
    assert.equal(snapshot.read()?.length>5,true);
    const parsed=JSON.parse(map.get(snapshot.KEY));
    assert.equal(parsed.items[0].user_id,undefined);
    parsed.savedAt=Date.now()-73*60*60*1000;
    map.set(snapshot.KEY,JSON.stringify(parsed));
    assert.equal(snapshot.read(),null);
    map.set(snapshot.KEY,'invalid json');
    assert.equal(snapshot.read(),null);
  }finally{if(original===undefined)delete globalThis.localStorage;else globalThis.localStorage=original;}
});
test('home preview round-trip retains public release dates and episode identity only',()=>{
  const original=globalThis.localStorage;
  const map=new Map();
  globalThis.localStorage={getItem:key=>map.get(key)||null,setItem:(key,value)=>map.set(key,String(value))};
  try{
    const catalog=Array.from({length:48},(_,i)=>({...make(i+1,2026,8),
      syncStatus:'synced',lastEpisodeNumber:i%2?'8':8,lastEpisodeSeason:'2',nextEpisodeNumber:9,
      nextEpisodeAt:'2026-11-26T10:00:00Z',scheduleSource:'AniList',
      time:140,duration:1400,source:'https://media.test/private.m3u8',
      episodes:[{number:8,sources:{Private:'https://media.test/private.m3u8'}}]}));
    snapshot.write(catalog,year,type);
    const restored=snapshot.read();
    assert.ok(restored.length>=5);
    for(const card of restored){
      assert.equal(card.lastEpisodeNumber,8);
      assert.equal(card.lastEpisodeSeason,2);
      assert.equal(card.nextEpisodeNumber,9);
      assert.equal(card.nextEpisodeAt,'2026-11-26T10:00:00Z');
      assert.equal(card.syncStatus,'synced');
      assert.equal(card.scheduleSource,'AniList');
      assert.equal(card.episodes.length,0);
      for(const field of ['time','duration','source','user_id','privateProgress'])assert.equal(card[field],undefined);
    }
    assert.ok(!map.get(snapshot.KEY).includes('private.m3u8'));
    const invalid=snapshot.sample([{...make(1,2026,8),lastEpisodeNumber:'8<script>',
      lastEpisodeSeason:-1,nextEpisodeNumber:Infinity}],year,type)[0];
    for(const field of ['lastEpisodeNumber','lastEpisodeSeason','nextEpisodeNumber'])assert.equal(invalid[field],undefined);
  }finally{if(original===undefined)delete globalThis.localStorage;else globalThis.localStorage=original;}
});
test('home never paints the first catalog batch and keeps SEO first paint without JS',()=>{
  const cards=[...html.matchAll(/<a\b[^>]*class="komi-discovery-card komi-seo-card"[^>]*>[\s\S]*?<\/a>/g)];
  assert.equal(cards.length,12,'The first paint retains twelve native recommendation links');
  const destinations=new Set();
  for(const [card] of cards){
    const href=card.match(/\bhref="(\/anime\/[1-9][0-9]{0,11})"/)?.[1];
    assert.ok(href,'A static recommendation must reach its anime without JavaScript');
    destinations.add(href);
    const label=card.match(/aria-label="([^"]+)"/)?.[1];
    const title=card.match(/<strong>([^<]+)<\/strong>/)?.[1];
    assert.ok(title);
    const metadata=card.match(/<small>([^<]+)<\/small>/)?.[1];
    assert.equal(label,[title,metadata].filter(Boolean).join(' · '),"A recommendation exposes its title and separated metadata");
    assert.doesNotMatch(card,/<button\b|data-komi-onclick/);
  }
  assert.equal(destinations.size,12,'Static recommendations must not duplicate the same title');
  assert.match(html,/src="\.\/komi-home-snapshot\.js(?:\?v=[\w.-]+)?"/);
  assert.match(app,/if \(currentView !== 'home'\) render\(\)/);
  assert.match(app,/if \(!komiHomeCatalogReady && !komiHomePreviewCatalog\)/);
  assert.match(app,/const homeAnimeList = komiHomeCatalogReady \? animeList : komiHomePreviewCatalog/);
  assert.match(app,/animeList:homeAnimeList/);
  assert.match(app,/komiLastHomeMarkup === homeMarkup/);
  assert.match(app,/area\.dataset\.komiHeaderKey === headerKey/);
});

test('daily hero keeps the full seed synopsis across compact, partial, and blank detail hydration',()=>{
 const daily=require('../komi-home-boot.js');
 require('../anime-description.js');
 const ids=['61316','61469','61967','60636','59978'];
 const full='Полный синопсис. '.repeat(70)+'Последнее предложение не теряется.';
 const seed=ids.map(id=>({id,desc:full,komiFullDescription:true}));
 for(const row of [{},{desc:'Untrusted short text'},{komiDetailsLoaded:true,desc:' <p> &nbsp;</p>'},
                  {komiDetailsLoaded:true,desc:'Аниме'}]){
   const result=daily.lineup(ids.map(id=>({id,...row})),seed);
   assert.equal(result.length,5);
   for(const card of result) assert.equal(card.desc,full);
 }
 const newest='Подтверждённая полная версия.';
 for(const card of daily.lineup(ids.map(id=>({id,komiDetailsLoaded:true,desc:newest})),seed))
   assert.equal(card.desc,newest);
});

test('initialization removes only v1–v3 public snapshots from both kinds of browser storage',()=>{
 const vm=require('node:vm');
 const mk=()=>new Map([
  ...[1,2,3,4].map(v=>['komi.public.home.preview.v'+v,'snapshot '+v]),
  ['watchProgress','keep-me'],['profile','untouched']
 ]);
 const a=mk(), b=mk();
 const ctx=vm.createContext({localStorage:{removeItem:k=>a.delete(k)},sessionStorage:{removeItem:k=>b.delete(k)}});
 const code=fs.readFileSync(path.join(__dirname,'../komi-home-snapshot.js'),'utf8');
 vm.runInContext(code,ctx);
 for(const data of [a,b]) assert.deepEqual([...data.keys()],['komi.public.home.preview.v4','watchProgress','profile']);
 const blocked=vm.createContext({get localStorage(){throw Error('blocked');},sessionStorage:{removeItem:k=>b.delete(k)}});
 b.set('komi.public.home.preview.v3','old');
 assert.doesNotThrow(()=>vm.runInContext(code,blocked));
 assert.equal(b.has('komi.public.home.preview.v3'),false);
});
test('v4 normalizes known names without shortening the complete synopsis',()=>{
 const desc='<p>яхве и ичиго-куросаки.</p> '+('Продолжение синопсиса. '.repeat(80))+'Финальная фраза.';
 const item=snapshot.safeCard({id:'60636',desc,komiFullDescription:true});
 assert.match(item.desc,/^Яхве и Ичиго Куросаки\./);
 assert.ok(item.desc.length>850);
 assert.match(item.desc,/Финальная фраза\.$/);
 assert.equal(item.komiFullDescription,true);
});
