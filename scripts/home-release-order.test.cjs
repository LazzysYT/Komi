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

test('fresh episodes follow private Continue and precede winter, recommendations and genres',()=>{
 const discovery=home();
 const markup=discovery.render(input([fresh,inactive,privateTitle],{
  currentUser:{authUserId:'owner-1',username:'alice'},resumeReady:true,
  progress:{alice_103:{season:1,index:0,time:94,duration:1440,updated:123},bob_101:{season:1,index:1,time:104,duration:1440,updated:321}}
 }));
 ordered(markup,['komi-home-hero','komi-home-continue','komi-home-updated','id="winter-picks"','komi-home-popular','komi-home-genres-section']);
 const continueMarkup=markup.slice(markup.indexOf('komi-home-continue'),markup.indexOf('komi-home-updated'));
 assert.match(continueMarkup,/Моя незаконченная серия/);
 assert.doesNotMatch(continueMarkup,/Свежий тайтл/);
 const releaseMarkup=markup.slice(markup.indexOf('komi-home-updated'),markup.indexOf('id="winter-picks"'));
 assert.match(releaseMarkup,/href="\/anime\/101\?season=2&episode=7#player"/);
 assert.match(releaseMarkup,/src="\/anime-artwork\.svg" data-komi-lazy-src="https:\/\/example\.test\/101\.jpg"/);
 assert.doesNotMatch(releaseMarkup,/Анонс не в выдаче/);
 const guest=discovery.render(input([fresh,privateTitle]));
 assert.doesNotMatch(guest,/komi-home-continue/);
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
 ordered(full,['komi-home-hero','komi-home-updated','komi-home-popular','komi-home-genres-section']);
 assert.doesNotMatch(full,/id="winter-picks"/);
 assert.match(full,/Свежий тайтл/);
 assert.doesNotMatch(full,/data-komi-fresh-placeholder/);
});
