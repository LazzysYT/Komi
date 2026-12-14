'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const core=require('../player-core');
const catalog=require('../api/catalog');
const anime=require('../api/anime');
const releases=require('../home-release-shelves');
const id=60566;
const year=new Date().getFullYear()+1;
const cvh=number=>'https://ru.yummyani.me/iframeCVH.html?dubbing_code=DubLikTV&anime_id='+id+'&episode='+number;
const dubbed='RUS · DubLikTV';
const valid='https://moonanime.art/embed/confirmed-animation-4';
const wrong=Array.from({length:32},(_,i)=>({number:i+1,season:1,title:'Эпизод '+(i+1),sources:{[dubbed]:cvh(i+1)}}));
const base={title:'Вечная любовь',originalTitle:'Nan Hong',year,type:'ona',syncStatus:'synced'};
const stale={...base,episodes:[],episodeCount:32, mainEpisodeCount:32, extraEpisodeCount:0,komiVerifiedDubMask:1};
const mixed=[wrong[0],{...wrong[3],sources:{...wrong[3].sources,['UKR · Confirmed']:valid}}, {...wrong[6],supplemental:true,sources:{Bonus:'https://media.example/confirmed-bonus.mp4'}}];

test('only the known CVH mapping is quarantined; valid alternate, extras and another title survive',()=>{
  assert.equal(core.announcedRelease(base,year),true);
  assert.deepEqual(core.episodeInventory(stale,id),{mainCount:0,extraCount:0});
  assert.deepEqual(core.episodeInventory({...base,episodes:wrong},id),{mainCount:0,extraCount:0});
  assert.deepEqual(core.episodeInventory({...base,episodes:mixed},id),{mainCount:1,extraCount:1});
  assert.deepEqual(core.episodeInventory({...stale,komiCvhSourceChecked:true,mainEpisodeCount:1,extraEpisodeCount:1},id),{mainCount:1,extraCount:1});
  assert.deepEqual(core.episodeInventory(stale,60567),{mainCount:32,extraCount:0});
  assert.deepEqual(core.watchEpisodeSources({bad:cvh(1),good:valid},{animeId:id}),{good:valid});
  assert.deepEqual(core.watchEpisodeSources({bad:cvh(1)},{animeId:id+1}),{bad:cvh(1)});
  assert.deepEqual(core.watchEpisodeSources({corrected:'https://ru.yummyani.me/other-player/1'},{animeId:id}),
    {corrected:'https://ru.yummyani.me/other-player/1'});
  const date=new Date().toISOString();
  const recent={...stale,id:String(id),lastEpisodeNumber:1,lastEpisodeAddedAt:date};
  assert.deepEqual(releases.selectRecent([recent],{core}),[]);
  assert.deepEqual(releases.selectRecent([{...recent,episodes:[wrong[0]],komiDetailsLoaded:true}],{core}),[]);
  assert.equal(releases.selectRecent([{...recent,episodes:mixed,komiDetailsLoaded:true,lastEpisodeNumber:4}],{core}).length,1);
});
function response(){
  return {statusCode:200,headers:{},body:'',setHeader(k,v){this.headers[k]=v;},end(str){this.body=str||'';}};
}
test('actual SSR catalog and title render the announcement; a valid future alternate remains watchable',async()=>{
  const original=global.fetch;
  let verified=false;
  global.fetch=async url=>{
    const isCard=/\/komi_catalog_(?:cards|first_screen)$/.test(new URL(url).pathname);
    return {ok:true,json:async()=>[{shikimori_id:id,data:isCard?(verified?{...stale,mainEpisodeCount:1,extraEpisodeCount:1,komiCvhSourceChecked:true}:stale):
      {...base,episodes:verified?mixed:wrong}}]};
  };
  try {
    let res=response(); await catalog({method:'GET',url:'/catalog',query:{}},res);
    assert.equal(res.statusCode,200);
    assert.match(res.body,new RegExp('stream-episodes">Анонс[\\s\\S]*'+year+' · ONA'));
    assert.doesNotMatch(res.body,/32 сер\./);
    res=response(); await anime({method:'GET',query:{id:String(id)}},res);
    assert.equal(res.statusCode,200);
    assert.match(res.body,/Анонс\. Серий для просмотра пока нет\./);
    assert.doesNotMatch(res.body,/Доступно серий|Смотреть в KomiAnime|Открыть плеер|#player|Доступен внешний плеер/);
    verified=true;
    res=response(); await catalog({method:'GET',url:'/catalog',query:{}},res);
  assert.ok(res.body.includes(year+' · ONA · 1 сер.'));
    res=response(); await anime({method:'GET',query:{id:String(id)}},res);
    assert.match(res.body,/Доступно серий: 1\. Дополнительных выпусков: 1\./);
    assert.match(res.body,/id="komiTitleWatchAction"[^>]*href="\/anime\/60566#player">▷ Смотреть онлайн<\/a>/);
  } finally {global.fetch=original;}
});
