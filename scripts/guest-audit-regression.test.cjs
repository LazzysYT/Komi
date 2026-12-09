'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=f=>fs.readFileSync(require('node:path').join(__dirname,'..',f),'utf8');
const part=(s,a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start+1);assert.ok(start>=0&&end>start,'extract '+a);return s.slice(start,end);};
const app=read('app-main.js');
test('partial catalog has no final count; playable and announcements are separate',()=>{
 const ctx=vm.createContext({KomiPlayerCore:require('../player-core'),catalogInitialLoadFailed:false,komiHomeCatalogReady:false,komiCatalogFirstCards:null,komiAnimeYear:a=>a.year,catalogDubLanguage:''});
 vm.runInContext(part(app,'function komiCatalogCountText','function komiCatalogEmptyMarkup'),ctx);
 vm.runInContext(part(app,'function komiCatalogPlayable','function komiCatalogFiltered'),ctx);
 assert.equal(ctx.komiCatalogCountText(48),'Загружаем каталог…');
 ctx.komiCatalogFirstCards=[{id:'42'}];
 ctx.komiCatalogIsDefaultBrowse=()=>true;
 assert.equal(ctx.komiCatalogCountText(48),'Первая страница · 1');
 ctx.komiHomeCatalogReady=true;
 assert.match(ctx.komiCatalogCountText(9096),/Найдено: 9/);
 assert.equal(ctx.komiCatalogPlayable({syncStatus:'no_match',episodeCount:0}),false);
 assert.equal(ctx.komiCatalogPlayable({syncStatus:'synced',episodeCount:9}),true);
 assert.equal(ctx.komiCatalogAnnounced({year:2999,episodeCount:0,syncStatus:'no_match'}),true);
 assert.equal(ctx.komiCatalogAnnounced({year:2999,episodeCount:9,syncStatus:'synced'}),false);
});
test('catalog return waits for complete data and restores the clicked card offset',()=>{
 const scroll=[];
 const ctx=vm.createContext({komiCatalogRestorePending:true,komiCatalogRestoreInFlight:false,komiHomeCatalogReady:false,catalogInitialLoadFailed:false,komiCatalogSavedPosition:()=>({url:'?year=2024',y:1000,anchor:'42',offset:33}),currentView:'catalog',komiIsCatalogRoute:()=>true,location:{search:'?year=2024'},document:{querySelector:()=>({getBoundingClientRect:()=>({top:200})})},window:{scrollY:100,scrollTo:o=>scroll.push(o.top)},requestAnimationFrame:fn=>fn(),komiCatalogClickedAnchor:'42'});
 vm.runInContext(part(app,'function komiRestoreCatalogPosition',"window.addEventListener('scroll'"),ctx);
 ctx.komiRestoreCatalogPosition();assert.deepEqual(scroll,[]);
 ctx.komiHomeCatalogReady=true;ctx.komiRestoreCatalogPosition();assert.deepEqual(scroll,[267]);
 assert.equal(ctx.komiCatalogRestorePending,false);
});
test('shop pagination, rarity and category survive browser history; typing replaces the current entry',()=>{
 const source=read('komi-shop-v3.js');
 for(const mobile of [false,true]){
  const entries=['https://komianime.online/shop'];let index=0;
  const location={href:entries[0]}, history={state:null,pushState:(_,__,p)=>{entries.splice(++index);entries[index]=location.href=new URL(p,location.href).href;},replaceState:(_,__,p)=>{entries[index]=location.href=new URL(p,location.href).href;}};
  const state={view:'catalog',category:'all',rarity:'',sort:'default',query:'',limit:0};
  const ctx=vm.createContext({root:{location,history,matchMedia:()=>({matches:mobile})},state,URL,season:'',seasons:[['winter','Зима']],categories:[['all','Все'],['title','Титулы']],rarityLabels:{epic:'Эпический'},sorts:[['default','По умолчанию']],forSale:()=>[{type:'title'}]});
  // Evaluate the same page-size declarations as the renderer instead of
  // letting the isolated route silently catch a missing dependency.
  vm.runInContext(part(source,'const PAGE_SIZE=','const state='),ctx);
  vm.runInContext(part(source,'function route(read=','function availableCategories'),ctx);
  ctx.route(true);assert.equal(state.limit,mobile?12:24);
  state.limit=48;state.rarity='epic';ctx.route();
  const carried=new URL(location.href);
  assert.equal(carried.searchParams.get('shop_page'),'2');
  assert.equal(carried.searchParams.get('shop_rarity'),'epic');
  state.category='title';state.rarity='';state.limit=mobile?12:24;ctx.route();
  assert.equal(entries.length,3);assert.equal(new URL(location.href).searchParams.has('shop_page'),false);
  assert.equal(new URL(location.href).searchParams.get('shop_category'),'title');
  state.query='test';ctx.route(false,true);assert.equal(entries.length,3);
  assert.equal(new URL(location.href).searchParams.get('shop_q'),'test');
  location.href=entries[--index];ctx.route(true);assert.equal(state.limit,48);assert.equal(state.category,'all');assert.equal(state.rarity,'epic');
  location.href=entries[++index];ctx.route(true);assert.equal(state.limit,mobile?12:24);assert.equal(state.category,'title');assert.equal(state.query,'test');
  ctx.season='winter';ctx.route();assert.equal(new URL(location.href).searchParams.get('shop_collection'),'winter');
  ctx.season='';ctx.route(true);assert.equal(ctx.season,'winter');
  location.href='https://komianime.online/shop?shop_rarity=constructor';ctx.route(true);assert.equal(state.rarity,'');
 }
});
test('guest premium does not call the authenticated user endpoint',async()=>{
 let verified=0, avatarPaints=0;
 const state={serial:0,avatarUrls:['https://example.test/previous-avatar.png'],client:{auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>{verified++;throw new Error('unexpected');}}}};
 const noop=()=>{};
 const paintProfileAvatars=()=>{avatarPaints++;assert.equal(state.avatarUrls.length,0,'clears the previous avatar before painting a guest state');};
 const ctx=vm.createContext({state,stopAudio:noop,paintProfileAvatars,normalizedPrefs:()=>({}),message:noop,refreshSelected:noop,paintStore:noop});
 vm.runInContext(part(read('premium-studio.js'),'async function loadAccount()','function initialize('),ctx);
 await ctx.loadAccount();assert.equal(avatarPaints,1);assert.equal(verified,0);assert.equal(state.userId,'');assert.equal(state.accountLoading,false);assert.equal(state.entitlementChecked,true);
});
test('anime detail preserves 404 and provides search and navigation',async()=>{
 const handler=require('../api/anime');
 const r={headers:{},setHeader(k,v){this.headers[k]=v;},end(body){this.body=body;}};
 await handler({method:'GET',query:{id:'invalid'}},r);
 assert.equal(r.statusCode,404);assert.match(r.body,/action="\/catalog"/);assert.match(r.body,/href="\/catalog"/);assert.match(r.body,/noindex/);
});
