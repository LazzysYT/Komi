const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8') + '\n' + fs.readFileSync(path.join(__dirname,'../app-main.js'),'utf8');
const start=html.indexOf('function loadDataFromCloud(');
const end=html.indexOf('        async function saveAnimeToCloud()',start);
assert.ok(start>=0&&end>start,'Unable to find catalog loader');
const source=html.slice(start,end);
const first=Array.from({length:48},(_,i)=>({
  shikimori_id:i+1,data:{title:'Anime '+(i+1),poster:'',episodeCount:2},updated_at:'2026-11-10T00:00:00Z'
}));

function fixture(secondValue, retryRows=[]){
 let resolveSecond;
 const second=secondValue===undefined?
   new Promise(resolve=>{resolveSecond=resolve;}):
   Promise.resolve(secondValue);
 const renders=[],errors=[],timers=new Map(),calls=[],cursors=[],signals=[],searchRefreshes=[];
 let nextTimer=1;
 const context=vm.createContext({
   _supabase:{
      from(table){
       if(table==='animes')return {select(){return this;},in(){return Promise.resolve({data:[],error:null});}};
       if(table!=='komi_catalog_cards')throw Error('unexpected table '+table);
       const query={
         select(){return this;},gt(column,id){assert.equal(column,'shikimori_id');cursors.push(id);return this;},order(){return this;},
         limit(n){calls.push(n);return this;},
         abortSignal(signal){signals.push(signal);return calls.length===1?Promise.resolve({data:first,error:null}):calls.length===2?second:Promise.resolve({data:calls.length===3?retryRows:[],error:null});}
       };
       return query;
      }
   },
   komiCatalogLoadPending:null,animeList:[],catalogInitialLoadComplete:false,catalogInitialLoadFailed:false,komiCatalogRevision:0,
   komiHomeCatalogReady:false,komiCatalogSearchReady:false,komiHomePreviewCatalog:null,currentView:'home',
   komiStoreReadyResume(){},
   komiRefreshOpenTitleSearch(){searchRefreshes.push(context.komiCatalogSearchReady);},
   window:{scheduler:{yield:()=>Promise.resolve()},KomiHomeSnapshot:{write(){}}},komiAnimeYear:a=>a.year,komiCatalogType:a=>a.type,
   currentUser:null,animeComments:{},userProfiles:{},userAnimeStatuses:{},
   userFriends:{},userNotifications:{},localStorage:{getItem(){return null;}},
   render(){renders.push({loaded:context.catalogInitialLoadComplete,count:context.animeList.length,ready:context.komiHomeCatalogReady})},
   updateNotificationsUI(){},
   AbortController,
   setTimeout(fn,ms){const id=nextTimer++;timers.set(id,{fn,ms});return id;},
   clearTimeout(id){timers.delete(id);},
   console:{log(){},warn(){},error(e){errors.push(String(e));}},
   Date,Error
 });
 vm.runInContext(source,context);
 return {context,renders,calls,cursors,timers,signals,errors,searchRefreshes,resolveSecond,run:()=>vm.runInContext('loadDataFromCloud()',context)};
}

test('the first 48 IDs load for catalog/search but never render a temporary home hero',async()=>{
 const x=fixture();
 const pending=x.run();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(x.renders.length,0,'Home hero must remain on SEO first paint during partial scan');
 assert.equal(x.context.animeList.length,48);
 assert.equal(x.calls[0],48);
 assert.equal(x.calls[1],1000);
 assert.equal(x.context.catalogInitialLoadComplete,true);
 assert.deepEqual(x.searchRefreshes,[false]);
 const later=[49,50].map(id=>({shikimori_id:id,data:{title:'Anime '+id},updated_at:'2026-11-10'}));
 x.resolveSecond({data:later,error:null});
 await pending;
 assert.equal(x.context.animeList.length,50);
 assert.deepEqual(x.calls,[48,1000,1000], 'Page scan continues until the first empty response');
 assert.equal(x.context.komiCatalogRevision,1, 'Full catalog completion invalidates public-list caches');
 assert.deepEqual(x.renders.at(-1),{loaded:true,count:50,ready:true});
 assert.equal(x.context.catalogInitialLoadFailed,false);
 assert.deepEqual(x.searchRefreshes,[false,true]);
});

function fireTimer(x, ms) {
 const entry=[...x.timers].find(([,timer])=>timer.ms===ms);
 assert.ok(entry,'Missing scheduled timer '+ms);
 x.timers.delete(entry[0]);
 entry[1].fn();
}

test('failed later page preserves the SEO hero and reuses the same cursor',async()=>{
 const recovered={shikimori_id:49,data:{title:'Recovered title',komiVerifiedDubMask:2},updated_at:'2026-11-10'};
 const x=fixture({data:null,error:{message:'later page offline'},status:503},[recovered]);
 const pending=x.run();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(x.context.catalogInitialLoadComplete,true);
 assert.equal(x.context.animeList.length,48);
 assert.deepEqual(x.cursors,[0,48]);
 assert.deepEqual(x.renders,[]);
 assert.deepEqual(x.searchRefreshes,[false]);
 fireTimer(x,2000);
 await pending;
 assert.deepEqual(x.cursors,[0,48,48,49]);
 assert.deepEqual(Array.from(x.context.animeList,row=>row.id),Array.from({length:49},(_,i)=>String(i+1)));
 assert.equal(x.context.animeList.at(-1).komiVerifiedDubMask,2);
 assert.deepEqual(x.renders,[{loaded:true,count:49,ready:true}]);
 assert.deepEqual(x.searchRefreshes,[false,true]);
 assert.equal(x.context.catalogInitialLoadFailed,false);
});

test('a stalled catalog page aborts at 12 seconds and retries its cursor without flashing the hero',async()=>{
 const x=fixture();
 const pending=x.run();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(x.context.animeList.length,48);
 fireTimer(x,12000);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(x.signals[1].aborted,true);
 assert.equal(x.context.animeList.length,48);
 assert.equal(x.context.komiHomeCatalogReady,false);
 assert.deepEqual(x.renders,[]);
 fireTimer(x,2000);
 await pending;
 assert.deepEqual(x.cursors,[0,48,48]);
 assert.equal(x.signals[2].aborted,false);
 assert.equal(x.context.komiHomeCatalogReady,true);
 assert.deepEqual(x.renders,[{loaded:true,count:48,ready:true}]);
});
