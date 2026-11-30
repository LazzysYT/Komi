'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const app=read('app-main.js');
const part=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)+a.length));
test('Russian one-letter typo finds Naruto in loaded catalogue',()=>{
 const c=vm.createContext({animeList:[{id:20,title:'Наруто',shikiRating:8},{id:1735,title:'Наруто: Ураганные хроники',shikiRating:8.2},{id:1,title:'Ковбой Бибоп',shikiRating:9}],komiCatalogRevision:1});
 vm.runInContext(part(app,'function komiSearchVariants(','// Returning to an unchanged'),c);
 const result=vm.runInContext("[...komiCatalogSearchScores(komiCatalogSearchTerms('нарута'))].sort((a,b)=>b[1]-a[1]).map(([a])=>a.id)",c);
 assert.equal(result[0],20);
});
test('consent chooses the known fallback, and the episode is revalidated',()=>{
 const core=require('../player-core.js');
 const sources={A:'https://embed.example/episode/1',B:'https://embed.example/episode/2'};
 const locked=core.selectPlaybackSource(sources,{adFreeOnly:true});
 assert.equal(locked.strictBlocked,true);assert.equal(locked.url,'');
 const fallback=core.fallbackPlaybackSource(sources,'Недоступно');
 assert.equal(core.selectPlaybackSource(sources,{adFreeOnly:false,requestedSource:fallback.name}).url,fallback.url);
 const pick=new Function('adFreeOnly','alternateSource','sourcePlan','sources','selectedSource','matchedSourceRequest','effectivePreference','KomiPlayerCore','audioLanguage',
   part(app,'const unverifiedFallback =','const isExternalPlayer =')+'return unverifiedFallback;');
 assert.equal(pick(true,'',locked,sources,'Недоступно','B','A',core),'B','explicit choice survives the consent gate');
 assert.equal(pick(true,'',locked,sources,'Недоступно',null,'B',core),'B','saved preference survives without opening an iframe');
 assert.equal(pick(true,'',{strictBlocked:false},sources,'B','B','B',core),'A','active source is not offered as its own alternative');
 const voices={A:sources.A,'UKR · Студія':sources.B};
 assert.equal(pick(true,'',locked,voices,'Недоступно',null,'A',core,'UKR'),'UKR · Студія','consent offers the matching voice without bypassing the gate');
 assert.match(app,/allowExternalEpisode === displayNumber && Number\(selectedSeason\) === activeSeason/);
 assert.match(app,/acceptExternalSource\(unverifiedFallback\)/);
 assert.match(app,/komiRetryUnavailableSource/);
});
test('guest Premium skips private profile lookup, signed member still reads it',async()=>{
 const p=read('komi-premium.js'),reads=[],ctx=vm.createContext({console,Date,Promise,Set,Map,CustomEvent:class{},
  window:{dispatchEvent(){}},document:{},apply(){},stamp:()=>'',activeIds:new Set(),rewards:new Map(),media:new Map(),names:new Map(),authEpoch:0,last:0,loaded:false,pending:null});
 let session=null;
 ctx.client={auth:{getSession:async()=>({data:{session},error:null})},from(table){reads.push(table);return {select(){return this},limit:async()=>({data:[],error:null})}}};
 vm.runInContext(part(p,'async function refresh(force)','function setClient('),ctx);
 await ctx.refresh(true);assert.equal(reads.includes('komi_profiles'),false);
 session={user:{id:'member'}};await ctx.refresh(true);assert.equal(reads.filter(t=>t==='komi_profiles').length,1);
});
