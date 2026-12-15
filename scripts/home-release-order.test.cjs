'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const code=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
function home({winter=true}={}){
 const context=vm.createContext({document:{documentElement:{classList:{contains:name=>winter&&name==='komi-winter'}}}});
 for(const file of ['home-release-shelves.js','home-discovery.js'])vm.runInContext(code(file),context);
 return context.KomiHomeDiscovery;
}
const item=(id,title,metadata={})=>({id,title,poster:'https://example.test/'+id+'.jpg',type:'Сериал',year:'2026',shikiRating:8,episodeCount:12,syncStatus:'synced',...metadata});
const fresh=item('101','Свежий тайтл',{lastEpisodeAddedAt:new Date(Date.now()-3600000).toISOString(),lastEpisodeNumber:7,lastEpisodeSeason:2});
const inactive=item('102','Анонс не в выдаче',{lastEpisodeAddedAt:fresh.lastEpisodeAddedAt,lastEpisodeNumber:8,syncStatus:'pending'});
const privateTitle=item('103','Моя незаконченная серия');
function input(animeList,more={}){
 return {animeList,year:anime=>anime.year,type:anime=>anime.type,artwork:anime=>anime.poster,describe:()=>'',genres:()=>'<p>Категории</p>',renderCard:anime=>'<article>'+anime.title+'</article>',...more};
}
function ordered(markup,parts){
 let from=0;
 for(const part of parts){const position=markup.indexOf(part,from);assert.notEqual(position,-1,'Missing/order mismatch for '+part);from=position+part.length;}
}

test('home puts owner-scoped progress before fresh releases and preserves guest releases',()=>{
 const discovery=home();
 const markup=discovery.render(input([fresh,inactive,privateTitle],{
  currentUser:{authUserId:'owner-1',username:'alice'},resumeReady:true,
  progress:{alice_103:{season:1,index:0,time:94,duration:1440,updated:123},bob_101:{season:1,index:1,time:104,duration:1440,updated:321}}
 }));
 ordered(markup,['komi-home-hero','komi-home-genres-section','Продолжить просмотр','komi-home-updated','id="winter-picks"','komi-home-popular']);
 assert.match(markup,/resumeKomiAnime\('103'\).*Продолжить с 1:34/);
 assert.doesNotMatch(markup,/resumeKomiAnime\('101'\)/);
 const releaseMarkup=markup.slice(markup.indexOf('komi-home-updated'),markup.indexOf('id="winter-picks"'));
 assert.match(releaseMarkup,/href="\/anime\/101\?season=2&amp;episode=7#player"/);
 assert.match(releaseMarkup,/data-komi-lazy-src="https:\/\/example\.test\/101\.jpg"/);
 assert.doesNotMatch(releaseMarkup,/Анонс не в выдаче/);
 const guest=discovery.render(input([fresh,privateTitle]));
 assert.doesNotMatch(guest,/Продолжить просмотр/);
 const guestProgress={'101':{season:2,index:6,episodeNumber:7,time:360,duration:1200,updated:125}};
 const resumed=discovery.render(input([fresh],{guestProgress}));
 ordered(resumed,['Продолжить просмотр','Серия 7','value="30"','data-dismiss-resume="101"','Свежие серии']);
 assert.doesNotMatch(discovery.render(input([fresh],{guestProgress,dismissed:{101:125}})),/Продолжить просмотр/);
 assert.match(discovery.render(input([fresh],{guestProgress,dismissed:{101:124}})),/Продолжить просмотр/);
 ordered(guest,['komi-home-hero','komi-home-updated','id="winter-picks"']);
});

test('partial preview makes no fresh-release claim and an empty saved preview can fill on full load',()=>{
 const discovery=home({winter:false});
 const partial=discovery.render(input([fresh],{freezePublic:true,publicReady:false}));
 assert.match(partial,/data-komi-fresh-placeholder/);
 assert.doesNotMatch(partial,/komi-home-release-card/);
 assert.match(partial,/Загружаем подборки/);
 const warm=discovery.render(input([privateTitle],{freezePublic:true,publicReady:true}));
 assert.match(warm,/data-komi-fresh-placeholder/);
 assert.doesNotMatch(warm,/komi-home-release-card/);
 assert.match(warm,/komi-home-popular/);
 const full=discovery.render(input([fresh,privateTitle],{freezePublic:true,publicReady:true,catalogRevision:1}));
 ordered(full,['komi-home-hero','komi-home-genres-section','komi-home-updated','komi-home-popular']);
 assert.doesNotMatch(full,/id="winter-picks"/);
 assert.match(full,/Свежий тайтл/);
 assert.doesNotMatch(full,/data-komi-fresh-placeholder/);
});

test('bounded public rows and persisted preview retain exact release links and quarter-ranked shelf IDs',()=>{
 const now=new Date(2026,11,7,14).getTime();
 const store=new Map();
 const setup=()=>{
  const context=vm.createContext({localStorage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)}});
  for(const file of ['player-core.js','home-release-shelves.js','home-discovery.js','komi-home-snapshot.js'])
   vm.runInContext(code(file),context);
  return context;
 };
 const fixtures=Array.from({length:10491},(_,i)=>item(String(i+1),'Title '+(i+1),{
  shikiRating:9.8-(i%100)/100,airedOn:'2026-02-01'
 }));
 // The low-rated Q4 group must beat all the higher rated Q1 candidates.
 // Equal rank must keep the source order, including across fresh exclusions.
 for(let i=0;i<28;i++){
  const key=['airedOn','aired_on','airDate'][i%3];
  fixtures[10000+i]=item(String(10001+i),'Title '+(10001+i),{[key]:'2026-11-25',shikiRating:7,
   ...(i<8?{lastEpisodeAddedAt:new Date(now-(i+1)*3600000).toISOString(),lastEpisodeNumber:'7',lastEpisodeSeason:'2'}:{})});
 }
 const cold=setup(), warm=setup(), preview=cold.KomiHomeSnapshot;
 const rank=(scope,list,options={})=>{
  const out=scope.KomiHomeDiscovery.render(input(list,{now,renderCard:a=>'<article data-test-title="'+a.id+'"></article>',...options}));
  const from=out.indexOf('id="home-recommendations"');
  const to=out.indexOf('<footer',from);
  return [...out.slice(from,to).matchAll(/data-test-title="(\d+)"/g)].map(m=>m[1]);
 };
 const releases=(scope,list)=>Array.from(scope.KomiHomeReleases.selectRecent(list,{now}),entry=>entry.href);
 const expected=rank(cold,fixtures);
 const bounded=cold.KomiHomeDiscovery.publicFeedCandidates(fixtures,now);
 assert.ok(bounded.length<=28);
 assert.equal(expected.length,12);
 assert.equal(expected[0],'10009');
 assert.deepEqual(rank(setup(),bounded),expected);
 assert.equal(releases(cold,fixtures).length,8);
 assert.deepEqual(releases(cold,bounded),releases(cold,fixtures));
 preview.persist(preview.sample(fixtures,a=>a.year,a=>a.type,now));
 const restored=warm.KomiHomeSnapshot.read();
 const frozen={freezePublic:true,publicReady:true,scheduleReady:false};
 assert.deepEqual(releases(warm,restored),releases(cold,fixtures));
 assert.deepEqual(rank(warm,restored,frozen),expected);
 assert.deepEqual(rank(warm,fixtures,{...frozen,scheduleReady:true,catalogRevision:1}),expected);
});

test('fresh episodes sort by episode timestamp; recommendations and the year partition never reuse their IDs',()=>{
 const now=new Date(2026,11,7,14).getTime();
 const at=hours=>new Date(now-hours*3600000).toISOString();
 const list=[
  item('31','Higher rating, older update',{shikiRating:9.8,lastEpisodeAddedAt:at(5),lastEpisodeNumber:4}),
  item('32','Latest episode',{shikiRating:8,last_episode_at:at(1),last_episode_number:5,last_episode_season:2}),
  item('3200','Duplicate alias',{shikimori_id:' 00032 ',shikiRating:10,airedOn:'2026-12-02',
    lastEpisodeAddedAt:at(2),lastEpisodeNumber:4}),
  item('32','Older duplicate',{shikiRating:10,lastEpisodeAddedAt:at(6),lastEpisodeNumber:4}),
  item('33','Metadata edit is not a release',{shikiRating:9.7,updated_at:at(0),lastEpisodeNumber:6,airedOn:'2026-12-01'}),
  item('34','Within-quarter lower rating',{shikiRating:8.1,aired_on:'2026-12-02'}),
  item('35','Within-quarter higher rating',{shikiRating:9,airedOn:'2026-11-29'}),
  item('36','Last quarter over earlier quarter',{shikiRating:10,airedOn:'2026-07-01'}),
  item('37','Year inferred from aired date',{year:'',shikiRating:7.8,airDate:'2026-01-03'}),
  item('38','Fallback earlier year',{year:'2025',shikiRating:9.6})
 ];
 const markup=home({winter:false}).render(input(list,{now,renderCard:a=>'<article data-test-title="'+a.id+'"></article>'}));
 const section=(from,to)=>markup.slice(markup.indexOf(from),markup.indexOf(to));
 const freshShelf=section('id="home-recent-rail"','id="home-recommendations"');
 const recommendations=section('id="home-recommendations"','id="home-current-year"');
 const year=section('id="home-current-year"','id="komiHomeUpcoming"');
 ordered(freshShelf,['/anime/32?season=2&amp;episode=5#player','/anime/31?episode=4#player']);
 assert.equal([...freshShelf.matchAll(/href="\/anime\/32\?/g)].length,1);
 assert.doesNotMatch(freshShelf,/Metadata edit|\/anime\/33/);
 const shelfIds=html=>[...html.matchAll(/data-test-title="(\d+)"/g)].map(m=>m[1]);
 assert.deepEqual(shelfIds(recommendations),['33','35','34','36','38']);
 assert.deepEqual(shelfIds(year),['37']);
 assert.doesNotMatch(freshShelf + recommendations + year,/Duplicate alias|data-test-title="3200"/);
 const staticMarkup=home({winter:false}).render(input(list,{now,staticPublic:true,
  renderCard:a=>'<article data-test-title="'+a.id+'"></article>'}));
 assert.deepEqual(shelfIds(staticMarkup),shelfIds(markup));
});

test('the year link survives when the only current-year title was already shown as a fresh episode',()=>{
 const list=[fresh,item('104','Previous year',{year:'2025'})];
 const markup=home({winter:false}).render(input(list));
 assert.match(markup,/id="home-current-year"[^>]*><a [^>]*href="\/catalog\?year=2026">Аниме 2026<\/a>/);
 assert.equal([...markup.matchAll(/<strong>Свежий тайтл<\/strong>/g)].length,1);
});

test('home calendar defaults to the nearest nonempty local day and preserves explicit All',()=>{
 const now=new Date(2026,11,7,12).getTime();
 const following=(days,hours)=>new Date(2026,11,7+days,hours).toISOString();
 const scope=vm.createContext({});
 vm.runInContext(code('home-release-shelves.js'),scope);
 const releases=scope.KomiHomeReleases;
 const base={now,animeList:[
  item('51','Later this week',{nextEpisodeAt:following(4,11)}),
  item('52','Next airing',{nextEpisodeAt:following(2,19)}),
  item('53','Outside the week',{nextEpisodeAt:following(8,9)})
 ]};
 const automatic=releases.renderUpcoming(base);
 assert.match(automatic,/data-home-schedule-day="2026-12-9"[^>]*aria-pressed="true"/);
 assert.match(automatic,/Next airing/);
 assert.doesNotMatch(automatic,/Later this week|Outside the week|data-selected-day=/);
 const stale=releases.renderUpcoming({...base,selectedDay:'2026-12-7'});
 assert.match(stale,/data-home-schedule-day="2026-12-7"[^>]*aria-pressed="false" disabled/);
 assert.match(stale,/data-home-schedule-day="2026-12-9"[^>]*aria-pressed="true"/);
 assert.match(stale,/Next airing/);
 const all=releases.renderUpcoming({...base,selectedDay:''});
 assert.match(all,/data-selected-day=""/);
 assert.match(all,/data-home-schedule-day="" aria-pressed="true"/);
 ordered(all,['Next airing','Later this week']);
 assert.doesNotMatch(all,/Outside the week/);
 const notice=releases.renderUpcoming({...base,animeList:[base.animeList[2]]});
 assert.equal(notice,'');
 assert.match(releases.renderUpcoming({...base,animeList:[],scheduleError:true}),/Обновить расписание/);
});


test('fresh rail can use known episode art, with a checked banner fallback',()=>{
 const scope=vm.createContext({});
 vm.runInContext(code('home-release-shelves.js'),scope);
 const anime=item('42','Cover fixture',{poster:'',banner:'https://example.test/banner.jpg'});
 const html=scope.KomiHomeReleases.renderRecent({posterSource:()=>({preferred:'/anime-artwork.svg'})},[{
  anime,id:'42',number:2,season:1,date:Date.now(),href:'/anime/42?season=1&episode=2#player',still:'https://example.test/episode.jpg'
 }]);
 assert.match(html,/data-komi-release-art="https:\/\/example\.test\/episode\.jpg"/);
 assert.match(html,/data-komi-lazy-src="https:\/\/example\.test\/banner\.jpg"/);
 assert.match(html,/href="\/anime\/42\?season=1&amp;episode=2#player"/);
});
