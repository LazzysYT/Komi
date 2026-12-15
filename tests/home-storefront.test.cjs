'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'app-main.js'),'utf8');
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function fixture(){
 const scope={URL,Date,Map,Set,escapeFriendHtml:escape,
  komiAnimeYear:a=>String(a.year),komiCatalogType:a=>a.type,komiCatalogPlayable:a=>a.syncStatus==='synced',
  komiCardPosterSource:raw=>({preferred:raw}),currentView:'home'};
 scope.window=scope;vm.createContext(scope);
 for(const name of ['anime-description.js','player-core.js','komi-genre-moods.js','home-release-shelves.js','home-discovery.js'])
  vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),scope,{filename:name});
 vm.runInContext(app.slice(app.indexOf('function renderCard('),app.indexOf('let komiRouletteRun')),scope);
 const animeList=Array.from({length:10},(_,i)=>({id:String(i+1),title:'Название '+(i+1),year:2026,type:'Сериал',
  poster:'https://example.org/'+i+'.jpg',desc:i?'': 'Аниме',shikiRating:8.6-i/10,episodeCount:12,syncStatus:'synced',genres:['Экшен'],episodes:[]}));
 const context={animeList,catalogRevision:1,currentUser:null,resumeReady:true,progress:{},
  renderCard:scope.renderCard,year:scope.komiAnimeYear,type:scope.komiCatalogType,artwork:a=>a.banner||a.poster,
  describe:value=>value||'',genres:()=>scope.KomiGenreMoods.pills(),quickCollections:[['all','Все аниме'],['short','На один вечер']],
  schedule:new Map(),now:Date.parse('2026-12-07T12:00:00Z')};
 return {scope,context,animeList,render:()=>scope.KomiHomeDiscovery.render(context)};
}
test('guest home presents quick filters, distinct shelves without an empty calendar or full catalogue grid',()=>{
 const f=fixture(),html=f.render();
 const order=['komi-home-hero','komi-home-genres-section','komi-home-popular','komi-home-current-year','komi-home-browse-footer'];
 const offsets=order.map(value=>html.indexOf(value));
 assert.ok(offsets.every((value,index)=>value>=0 && (!index || value>offsets[index-1])));
 assert.doesNotMatch(html,/komi-home-continue|komi-hub-resume|komi-resume-loading|komiLeaderboard|komi-hub-catalog-preview|class="anime-grid"|Все фильтры|Войдите/);
 assert.match(html,/<h2 id="home-recommendations-title">Новинки и продолжения<\/h2>/);
 assert.match(html,/<h2 id="home-current-year-title">Аниме 2026<\/h2>/);
 assert.match(html,/class="komi-home-filter-pill" aria-pressed="true"[^>]*>Все аниме/);
 assert.match(html,/class="komi-home-filter-pill" aria-pressed="false"[^>]*>На один вечер/);
 assert.doesNotMatch(html,/komi-home-calendar-notice|komi-home-upcoming/);
 assert.doesNotMatch(html,/Популярное прямо сейчас|Топ зрителей/);
});
test('winter keeps its collection and controls without an extra editorial card',()=>{
 const f=fixture();
 f.scope.document={documentElement:{classList:{contains:name=>name==='komi-winter'}}};
 const html=f.render();
 assert.match(html,/id="winter-picks"/);
 assert.match(html,/aria-controls="winter-picks-rail"/);
 assert.doesNotMatch(html,/komi-winter-weekly|Аниме на снежный вечер/);
});
test('a populated upcoming schedule follows genres and precedes the catalogue footer',()=>{
 const f=fixture();
 const scheduledAt=f.context.now+3600000;
 f.context.schedule.set(1,{at:scheduledAt,episode:13});
 // The homepage calendar intentionally shows the selected local day only.
 // Pin the fixture to the scheduled item's day so this test stays deterministic across midnight.
 const scheduledDay=new Date(scheduledAt);
 f.context.selectedDay=[scheduledDay.getFullYear(),scheduledDay.getMonth()+1,scheduledDay.getDate()].join('-');
 const html=f.render();
 assert.ok(html.indexOf('komi-home-upcoming')>html.indexOf('komi-home-genres-section'));
 assert.ok(html.indexOf('komi-home-upcoming')<html.indexOf('komi-home-browse-footer'));
 assert.match(html,/Серия 13/);
});
test('valid daily lineups never compute a discarded full-catalog featured selection',()=>{
 const f=fixture();let featuredCalls=0;const yearCalls=[];
 f.scope.KomiHeroDaily={lineup:()=>f.animeList.slice(5),artwork:()=>''};
 f.scope.KomiHomeSnapshot={featured(){featuredCalls++;return f.animeList.slice(0,5);}};
 f.context.year=anime=>{yearCalls.push(anime.id);return f.scope.komiAnimeYear(anime);};
 const heroIds=html=>[...html.matchAll(/<article class="hero-slide\b[^>]*data-komi-anime-id="([^"]+)"/g)].map(match=>match[1]);
 for(const revision of [1,1,2]){
  f.context.catalogRevision=revision;
  yearCalls.length=0;
  assert.deepEqual(heroIds(f.render()),['6','7','8','9','10']);
  assert.deepEqual(yearCalls,['6','7','8','9','10'],'only the five displayed daily titles need year labels');
 }
 assert.equal(featuredCalls,0,'daily selection must not sort the catalog for an unused fallback');
});
test('an insufficient daily lineup computes and caches the original featured fallback',()=>{
 const f=fixture();let daily=f.animeList.slice(5),featuredCalls=0;
 vm.runInContext(fs.readFileSync(path.join(root,'komi-home-snapshot.js'),'utf8'),f.scope);
 const featured=f.scope.KomiHomeSnapshot.featured;
 f.scope.KomiHomeSnapshot.featured=(...args)=>{featuredCalls++;return featured(...args);};
 f.scope.KomiHeroDaily={lineup:()=>daily,artwork:()=>''};
 const before=f.render();
 daily=f.animeList.slice(0,1);
 const after=f.render();
 const ids=[...after.matchAll(/<article class="hero-slide\b[^>]*data-komi-anime-id="([^"]+)"/g)].map(match=>match[1]);
 assert.deepEqual(ids,Array.from(featured(f.animeList,f.context.year),anime=>String(anime.id)));
 assert.equal(featuredCalls,1,'fallback must be available without a catalog revision change');
 const recommendations=html=>html.match(/<section class="komi-home-shelf komi-feature-section komi-home-popular"[^>]*>[\s\S]*?<\/section>/)?.[0];
 assert.equal(recommendations(after),recommendations(before),'daily availability must not change recommendations');
 f.render();assert.equal(featuredCalls,1,'reuse the computed fallback on an unchanged catalog');
 f.context.catalogRevision++;
 f.render();assert.equal(featuredCalls,2,'a new catalog revision must refresh the fallback');
});
test('the legacy hero fallback preserves year/rating order, stable ties and episode eligibility',()=>{
 const f=fixture();let daily=f.animeList.slice(5);
 f.scope.KomiHeroDaily={lineup:()=>daily,artwork:()=>''};
 Object.assign(f.animeList[0],{poster:'http://example.org/unsafe.jpg',year:2029,shikiRating:10});
 Object.assign(f.animeList[1],{episodeCount:0,year:2028,shikiRating:10});
 Object.assign(f.animeList[2],{year:2027,shikiRating:8.4});
 Object.assign(f.animeList[3],{year:2027,shikiRating:6.9});
 Object.assign(f.animeList[4],{year:2026,shikiRating:8.4});
 Object.assign(f.animeList[5],{year:2026,shikiRating:8.4});
 Object.assign(f.animeList[6],{episodeCount:0,episodes:[{}],year:2027,shikiRating:9});
 f.render();
 daily=[];
 const expected=f.animeList.filter(anime=>/^https:\/\//i.test(anime.poster||'')&&
  Number(anime.shikiRating)>=7&&(Number(anime.episodeCount)||anime.episodes.length)>0)
  .sort((a,b)=>Number(b.year)-Number(a.year)||Number(b.shikiRating)-Number(a.shikiRating))
  .slice(0,5).map(anime=>anime.id);
 const html=f.render();
 assert.deepEqual([...html.matchAll(/<article class="hero-slide\b[^>]*data-komi-anime-id="([^"]+)"/g)].map(match=>match[1]),expected);
 assert.deepEqual(expected,['7','3','5','6','8']);
});
test('bounded recommendations rank the current season, then rating, without mixing in fresh episodes',()=>{
 const f=fixture(), now=Date.parse('2026-12-06T12:00:00Z');
 f.context.now=now;
 f.context.freezePublic=true;
 f.context.publicReady=true;
 f.context.scheduleReady=false;
 const rows=[
  {...f.animeList[0],year:2026,airedOn:'2026-10-05',shikiRating:8},
  {...f.animeList[1],year:2026,airedOn:'2026-11-05',shikiRating:9},
  {...f.animeList[2],year:2026,airedOn:'2026-04-05',shikiRating:9.9},
  {...f.animeList[3],year:2025,airedOn:'2025-10-05',shikiRating:10},
  {...f.animeList[4],year:2026,airedOn:'2026-10-05',shikiRating:Infinity}
 ];
 f.scope.KomiHeroDaily={lineup:()=>rows.slice(0,2),artwork:()=>''};
 f.context.animeList=rows;
 const recommendationIds=html=>[...(html.match(/<section class="komi-home-shelf komi-feature-section komi-home-popular"[^>]*>[\s\S]*?<\/section>/)?.[0]||'')
   .matchAll(/<article[^>]*data-komi-anime-id="(\d+)"/g)].map(match=>match[1]);
 assert.deepEqual(recommendationIds(f.render()),['2','1','4']);
 const yearShelf=f.render().match(/id="home-current-year"[\s\S]*?<\/section>/)?.[0]||'';
 assert.deepEqual([...yearShelf.matchAll(/data-komi-anime-id="(\d+)"/g)].map(m=>m[1]),['3']);
 const fresh={...rows[1],lastEpisodeAddedAt:new Date(now-60000).toISOString(),lastEpisodeNumber:12};
 f.context.animeList=[rows[0],fresh,...rows.slice(2)];
 f.context.catalogRevision++;
 f.context.scheduleReady=true;
 const html=f.render();
 assert.match(html,/id="home-recent-rail"[\s\S]*?<a class="komi-release-watch" href="\/anime\/2\?/);
 assert.deepEqual(recommendationIds(html),['1','4']);
 assert.deepEqual(recommendationIds(f.render()),['1','4']);
 assert.equal(rows[1].lastEpisodeAddedAt,undefined);
});

test('only the active owner’s unfinished progress renders in the home rail',()=>{
 const f=fixture(); f.context.currentUser={username:'owner',authUserId:'uid-a'};
 const p={season:2,index:3,time:143,duration:1440,updated:200};
 f.context.progress={owner_1:p,owner_2:{...p,time:0,updated:500},owner_3:{...p,time:1438,updated:600},owner_4:{...p,time:0,duration:0,updated:600},other_5:p};
 const items=f.scope.KomiHomeDiscovery.recentProgress(f.context,f.animeList);
 assert.deepEqual(Array.from(items,x=>x.anime.id),['4','1']);assert.equal(items[1].p,p);
 const html=f.render();
 assert.match(html,/Продолжить просмотр/);
 assert.match(html,/resumeKomiAnime\('1'\)/);
 assert.doesNotMatch(html,/resumeKomiAnime\('[235]'\)/);
 assert.doesNotMatch(html,/Убрать|Удалить прогресс/);
});
test('cached owner snapshot applies same unfinished boundary before limiting',()=>{
 const f=fixture(),p={season:1,index:0,time:22,duration:120,updated:100};
 f.context.currentUser={username:'owner',authUserId:'uid-a'};f.context.resumeReady=false;
 f.context.resumePreview=[{anime:f.animeList[0],p:{...p,time:0}},{anime:f.animeList[1],p:{...p,time:115}},{anime:f.animeList[2],p:{...p,duration:0}}];
 assert.deepEqual(Array.from(f.scope.KomiHomeDiscovery.recentProgress(f.context,[]),x=>x.anime.id),['3']);
 f.context.currentUser=null;assert.equal(f.scope.KomiHomeDiscovery.recentProgress(f.context,[]).length,0);
});
test('discovery cards keep a native detail link with separate quick actions and escaped metadata',()=>{
 const f=fixture(),anime={...f.animeList[0],title:'<img onerror=alert(1)> & название'};
 const card=f.scope.renderCard(anime,{variant:'discovery'});
 assert.match(card,/<a class="komi-discovery-card" href="\/anime\/1"/);
 assert.match(card,/<\/a><div class="komi-poster-actions"><div class="komi-poster-overlay" data-komi-card-panel><\/div><\/div><\/div>/);
 assert.doesNotMatch(card,/data-komi-quick-status|komi-catalog-watch|Постер недоступен|>Подробнее</);
 assert.match(card,/width="240" height="360"/);
 assert.match(card,/2026 · Сериал · 12 сер\./);
 assert.match(card,/&lt;img onerror=alert\(1\)&gt; &amp; название/);
 assert.doesNotMatch(card,/komi-card-status|Watch Party|role="button"|onerror="alert/);
 assert.equal(f.scope.renderCard({...anime,id:'bad"id'},{variant:'discovery'}),'');
});
test('anime hero slides offer watching and details and only active artwork has priority',()=>{
 const f=fixture(),html=f.render();
 const hero=html.slice(html.indexOf('<section class="komi-home-hero"'),html.indexOf('</section>')+10);
 assert.doesNotMatch(hero,/komi-hub-genres|>Аниме<|12 эп\.|data-komi-quick-status/);
 const articles=hero.match(/<article\b[\s\S]*?<\/article>/g)||[];
 const animeSlides=articles.filter(article=>article.includes('data-komi-anime-id='));
 assert.equal(animeSlides.length,5);
 for(const article of animeSlides) {
  const row=article.match(/<div class="hero-buttons">[\s\S]*?<\/div>/)?.[0]||'';
  assert.equal((row.match(/<(?:a|button)\b/g)||[]).length,4);
  assert.match(row,/class="komi-hero-party"/);
  assert.match(row,/\/anime\/[1-9]\d*#player/);
  assert.match(row,/>Смотреть<\/span>/);
  assert.match(row,/class="komi-hub-info" href="\/anime\/[1-9]\d*"/);
  assert.match(article,/<h2 class="komi-hub-title-text"><a href="\/anime\/[1-9]\d*">/);
 }
 assert.equal((hero.match(/fetchpriority="high"/g)||[]).length,1);
 assert.equal((hero.match(/data-komi-hero-deferred-src/g)||[]).length,articles.length-1);
});
test('an announcement with no confirmed playback opens the title details',()=>{
 const f=fixture();
 Object.assign(f.animeList[0],{syncStatus:'unmatched',status:'announced'});
 const lead=f.render().match(/<article\b[^>]*data-komi-anime-id="1"[\s\S]*?<\/article>/)?.[0];
 assert.match(lead,/<span>★ 8\.60<\/span> <span>2026 · TV · Анонс<\/span>/);
 assert.match(lead,/<a class="komi-hub-info" href="\/anime\/1"><span>Подробнее<\/span>/);
 assert.doesNotMatch(lead,/#player|Смотреть/);
});
test('Hero metadata shows only supplied classification and a real episode count',()=>{
 const f=fixture();
 Object.assign(f.animeList[0],{status:'ongoing',age_rating:'16+',episodeCount:12});
 const lead=f.render().match(/<article\b[^>]*data-komi-anime-id="1"[\s\S]*?<\/article>/)?.[0];
 assert.match(lead,/<span>2026 · TV · Выходит · 12 сер\.<\/span> <span>16\+<\/span>/);
 Object.assign(f.animeList[0],{age_rating:'8.60',rating:'8.60'});
 assert.doesNotMatch(f.render(),/<span>16\+<\/span>|<span>8\.60\+<\/span>/);
});
test('five real slides retain native title routes and defer unselected artwork',()=>{
 const f=fixture(),before=JSON.stringify(f.animeList);
 const heroOf=()=>f.render().match(/<section class="komi-home-hero"[\s\S]*?<\/section>/)?.[0]||'';
 let hero=heroOf();
 let slides=hero.match(/<article\b[\s\S]*?<\/article>/g)||[];
 assert.equal(slides.length,5);
 assert.doesNotMatch(hero,/data-komi-promo=/);
 assert.match(hero,/01 \/ 05/);
 assert.equal((hero.match(/class="hero-dot(?: active)?"/g)||[]).length,5);
 assert.match(slides.at(-1),/data-komi-hero-deferred-src=/);
 f.context.currentSlideIndex=4;
 hero=heroOf();slides=hero.match(/<article\b[\s\S]*?<\/article>/g)||[];
 assert.match(slides.at(-1),/class="hero-slide [^"]+ active"/);
 assert.doesNotMatch(slides.at(-1),/data-komi-hero-deferred-src/);
 assert.match(hero,/05 \/ 05/);
 assert.equal((hero.match(/fetchpriority="high"/g)||[]).length,1);
 assert.equal(JSON.stringify(f.animeList),before);
});
test('home genre native links carry the filter and use no expanded catalogue controls',()=>{
 const f=fixture(),html=f.context.genres();
 assert.match(html,/<a class="komi-home-filter-pill" href="\/catalog\?genre=%D0%AD%D0%BA%D1%88%D0%B5%D0%BD"/);
 assert.doesNotMatch(html,/<details|<select|Сортировка|Все фильтры/);
});
test('genre navigation resets stale pagination and old category without dropping the selected genre',()=>{
 const scope={availableGenresList:['Экшен'],currentView:'home',catalogVisibleCount:500,komiCatalogRestorePending:true,
  catalogCollection:'movies',catalogCategory:'movies',catalogFilterType:'Фильм',catalogFilterYear:'2020',catalogSearchQuery:'old',
  komiCatalogPageSize:()=>24,navigate:view=>scope.destination=view,komiSmoothToCatalog:()=>{}};
 vm.createContext(scope);
 vm.runInContext(app.slice(app.indexOf('function komiApplyMoodGenre('),app.indexOf("document.addEventListener('click'",app.indexOf('function komiApplyMoodGenre(')))+';komiApplyMoodGenre("Экшен");',scope);
 assert.equal(scope.destination,'catalog');assert.equal(scope.catalogFilterGenre,'Экшен');
 assert.equal(scope.catalogVisibleCount,24);assert.equal(scope.komiCatalogRestorePending,false);
 assert.equal(scope.catalogFilterYear,'Все');assert.equal(scope.catalogCategory,'all');assert.equal(scope.catalogSearchQuery,'');
});

test('every static and hydrated genre tile has its own local artwork',()=>{
 const {scope}=fixture();
 const staticHome=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const sprite=fs.readFileSync(path.join(root,'komi-mood-art.svg'),'utf8');
 const hydrated=scope.KomiGenreMoods.render({navigation:true,deferImages:true});
 const keys=html=>[...html.matchAll(/class="komi-mood-art" src="\/komi-mood-art\.svg#([a-z]+)"/g)].map(match=>match[1]);
 const expected=['action','romance','fantasy','daily','drama','comedy','horror','sports','isekai','mind'];
 assert.deepEqual(keys(staticHome),expected);
 assert.deepEqual(keys(hydrated),expected);
 for(const key of expected) assert.match(sprite,new RegExp('<view id="'+key+'" viewBox="[^"]+"/>'));
 assert.match(hydrated,/data-komi-lazy-src="https:\/\/s4\.anilist\.co\/[^"]+189046[^"]+"/);
});

test('genre cover retries the origin once and then restores its local illustration',()=>{
 let onError;
 const scope={document:{addEventListener(type,listener,capture){assert.equal(type,'error');assert.equal(capture,true);onError=listener;}}};
 scope.window=scope;
 vm.runInNewContext(fs.readFileSync(path.join(root,'komi-genre-moods.js'),'utf8'),scope);
 const fallback='/komi-mood-art.svg#isekai', direct='https://s4.anilist.co/example.jpg';
 const attrs={'data-komi-mood-fallback':fallback,'data-komi-mood-direct':direct,src:'https://wsrv.nl/image'};
 const image={getAttribute:key=>attrs[key],removeAttribute:key=>delete attrs[key],set src(value){attrs.src=value;}};
 onError({target:image});
 assert.equal(attrs.src,direct);
 onError({target:image});
 assert.equal(attrs.src,fallback);
 onError({target:image});
 assert.equal(attrs.src,fallback);
});

test('cold home reserves the releases rail without provisional cards; warm shelves keep their original cards',()=>{
 const f=fixture();
 f.context.freezePublic=true;
 f.context.publicReady=false;
 f.context.scheduleReady=false;
 const cold=f.render();
 assert.match(cold,/Загружаем подборки/);
 assert.match(cold,/komi-home-updated[^>]*data-komi-fresh-placeholder/);
 assert.doesNotMatch(cold,/komi-home-popular|komi-home-release-card|komi-home-upcoming/);
 f.context.publicReady=f.context.scheduleReady=true;
 const shelf=html=>html.match(/<section class="komi-home-shelf komi-feature-section komi-home-popular"[^>]*>[\s\S]*?<\/section>/)?.[0];
 const first=shelf(f.render());
 assert.match(first,/href="\/anime\/1"/);
 f.context.animeList=[{...f.animeList[0],id:'100',title:'New top title',shikiRating:10},...f.animeList];
 f.context.catalogRevision++;
 assert.equal(shelf(f.render()),first);
 assert.doesNotMatch(first,/\/anime\/100"/);
});


test('home genre pills use native filtered links without requesting thumbnail artwork',()=>{
 const {scope}=fixture();
 const html=scope.KomiGenreMoods.pills();
 assert.match(app,/genres:\(\) => window\.KomiGenreMoods\.pills\(\)/);
 assert.match(html,/class="komi-home-filter-pill" href="\/catalog\?genre=[^"]+" data-komi-mood-genre="Экшен"/);
 assert.doesNotMatch(html,/<img\b|data-komi-lazy-src/);
});


test('fresh shelf preflight uses the captured scroll offset, without forcing layout at the top',()=>{
 const {scope}=fixture();
 let scrollReads=0,rectReads=0;
 const view={innerHeight:800,get scrollY(){scrollReads++;return 80;}};
 const current={ownerDocument:{defaultView:view},querySelector:()=>null};
 const shelf={parentElement:current,matches:()=>true,getBoundingClientRect(){
  rectReads++;return {top:65,bottom:360};
 }};
 current.children=[shelf];
 const container={querySelector:()=>current};
 const markup='<section id="komiHomeRecentTitle"></section>';
 assert.equal(scope.KomiHomeDiscovery.beforeFreshShelf(container,markup,0),null);
 assert.equal(scope.KomiHomeDiscovery.beforeFreshShelf(container,markup,-5),null);
 assert.equal(scrollReads,0);
 assert.equal(rectReads,0);
 const anchor=scope.KomiHomeDiscovery.beforeFreshShelf(container,markup,80);
 assert.equal(anchor.node,shelf);
 assert.equal(anchor.top,65);
 assert.equal(scrollReads,0,'use the opening scroll offset without rereading from DOM');
 assert.equal(rectReads,1,'only the necessary pre-mutation anchor rect is read');
});


test('generated home HTML has unique IDs, separated metadata and no schedule without confirmed dates',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const shelves=html.split('<!-- komi-static-public-shelves -->')[1]?.split('<!-- /komi-static-public-shelves -->')[0];
 assert.ok(shelves,'generated public shelves must exist before JavaScript');
 const ids=[...shelves.matchAll(/<article\b[^>]*data-komi-anime-id="(\d+)"/g)].map(m=>m[1]);
 assert.ok(ids.length>=6);
 assert.equal(new Set(ids).size,ids.length);
 assert.match(shelves,/<h2[^>]*>Новинки и продолжения<\/h2>/);
 assert.match(shelves,/<h2[^>]*>Аниме \d{4}<\/h2>/);
 assert.match(shelves,/\d{4} · (?:Сериал|Фильм|OVA|ONA)/);
 assert.doesNotMatch(shelves,/\d{4}Сериал|Постер недоступен/);
 assert.doesNotMatch(shelves,/id="komiHomeUpcoming"/);
});
test('v4 public snapshot retains complete cleaned descriptions and provenance',()=>{
 const snapshot=require('../komi-home-snapshot.js');
 const description=require('../anime-description.js');
 const desc='[b]'+('Полное описание продолжается. '.repeat(45))+'Последнее предложение.[/b]';
 const card=snapshot.safeCard({id:'123',desc,komiFullDescription:true});
 assert.equal(snapshot.KEY,'komi.public.home.preview.v4');
 assert.ok(card.desc.length>850);
 assert.equal(card.desc,description.clean(desc));
 assert.equal(card.komiFullDescription,true);
});

test('home selection replaces only the first shelf and restores releases',()=>{
 const {context,render}=fixture();
 context.quickCollections.push(['recent','Свежие серии']);
 context.selection='recent';
 const original=render();
 assert.match(original,/aria-pressed="true"[^>]*>Обновления/);
 context.selection='short';
 context.matchesSelection=anime=>anime.id==='2';
 const changed=render();
 const rail=changed.split('id="today-picks-rail"')[1].split('</section>')[0];
 assert.match(rail,/href="\/anime\/2"/);
 assert.doesNotMatch(rail,/href="\/anime\/1"/);
 assert.doesNotMatch(changed,/id="komiHomeRecentTitle"/);
 context.selection='recent';
 assert.equal(render(),original);
});

test('history shows known progress and elapsed time without inventing unknown completion',()=>{
 const {scope,context}=fixture();
 context.guestProgress=Object.fromEntries([[100,100],[25,100],[10,0]].map(([time,duration],i)=>
   [String(i+1),{time,duration,index:0,season:1,updated:10-i}]));
 const html=scope.KomiHomeDiscovery.renderResume(context,true);
 assert.deepEqual([...html.matchAll(/<progress[^>]*value="(\d+)"/g)].map(m=>m[1]),['100','25']);
 assert.match(html,/Продолжить с 0:10/);
});
