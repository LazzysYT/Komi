'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../app-main.js'),'utf8');
const start=app.indexOf('const initialCatalogPromise = new Promise');
const end=app.indexOf('// Let the public catalog load first',start);
assert.ok(start>=0&&end>start);
const source=app.slice(start,end)+'\ninitialCatalogPromise;';

function fixture({route='home',ready=false,withImage=false,seeded=false,directTitle=false,seededWatch=false,targetedWatch=false}={}) {
  let release, calls=0, next=0;
  const events=new EventTarget(), timers=new Map();
  const doc=new EventTarget();
  const image=withImage?Object.assign(new EventTarget(),{complete:ready}):null;
  const promise=new Promise(resolve=>{release=resolve;});
  const context={
    window:Object.assign(events,{KomiHeroDaily:{firstImage:{ready,promise}}}),
    document:Object.assign(doc,{querySelector:selector=>selector.includes('komi-watch-entry-id')?(seededWatch||targetedWatch?{content:'52991'}:null):image}),currentView:route,
    komiHomePreviewCatalog:[{id:'61316'}],komiRouteView:()=>route,
    komiCatalogFirstCards:seeded?[{id:'61316'}]:null,komiHomeCatalogReady:false,
    komiCatalogIsDefaultBrowse:()=>true,komiStartCatalogFromSeed:null,
    profileTargetUser:null,currentUser:null,komiStartCatalogFromGuestProfile:null,komiStartCatalogAfterShop:null,
    komiSeoTitleLookup:directTitle||targetedWatch?promise:null,
    animeList:seededWatch?[{id:'52991',komiDetailsLoaded:true}]:[],
    location:{search:directTitle?'?anime=52991':''},URLSearchParams,
    loadDataFromCloud(){calls++;return Promise.resolve();},
    setTimeout(fn,ms){const id=++next;timers.set(id,{fn,ms});return id;},
    clearTimeout(id){timers.delete(id);}
  };
  const completed=vm.runInNewContext(source,context);
  return {events,doc,timers,release,completed,animeList:context.animeList,calls:()=>calls};
}

test('a daily image not yet mounted keeps background catalog requests behind its decode',async()=>{
  const x=fixture();
  assert.equal(x.calls(),0);
  x.release(true);
  await x.completed;
  assert.equal(x.calls(),1);
  assert.equal(x.timers.size,0);
});

test('user input bypasses the image wait and later decode cannot start another catalog scan',async()=>{
  const x=fixture();
  x.events.dispatchEvent(new Event('pointerdown'));
  await x.completed;
  x.release(true);
  await Promise.resolve();
  assert.equal(x.calls(),1);
  assert.equal(x.timers.size,0);
});

test('a stalled image cannot block the catalog beyond the bounded head start',async()=>{
  const x=fixture();
  const [{fn,ms}]=[...x.timers.values()];
  assert.equal(ms,1800);
  fn();
  await x.completed;
  assert.equal(x.calls(),1);
});

test('catalog routes and decoded previews load catalog data immediately',async()=>{
  for(const options of [{route:'catalog'},{ready:true},{ready:true,withImage:true}]) {
    const x=fixture(options);
    await x.completed;
    assert.equal(x.calls(),1);
    assert.equal(x.timers.size,0);
  }
});

test('the ordered catalog stays ready to browse and loads the full index on first input',async()=>{
  const x=fixture({route:'catalog',seeded:true});
  assert.equal(x.calls(),0);
  assert.equal(x.timers.size,0);
  x.events.dispatchEvent(new Event('scroll'));
  assert.equal(x.calls(),0);
  x.events.dispatchEvent(new Event('keydown'));
  await x.completed;
  assert.equal(x.calls(),1);
});

test('a failed first frame releases background work instead of leaving an endless wait',async()=>{
  const x=fixture();
  x.release(false);
  await x.completed;
  assert.equal(x.calls(),1);
});

test('a direct player link starts the catalog after its targeted title lookup',async()=>{
  const x=fixture({directTitle:true});
  assert.equal(x.calls(),0);
  x.release(true);
  await x.completed;
  assert.equal(x.calls(),1);
  assert.equal(x.timers.size,0);
});

test('a seeded player waits for viewer input instead of loading the full catalog on automatic focus',async()=>{
  const x=fixture({seededWatch:true});
  x.events.dispatchEvent(new Event('focusin'));
  assert.equal(x.calls(),0);
  assert.equal(x.timers.size,0);
  x.events.dispatchEvent(new Event('keydown'));
  await x.completed;
  assert.equal(x.calls(),1);
});

test('large titles use the targeted result and fall back to the full catalogue on failure',async()=>{
  const success=fixture({targetedWatch:true});
  success.animeList.push({id:'52991',komiDetailsLoaded:true});
  success.release();
  await Promise.resolve();
  assert.equal(success.timers.size,0);
  assert.equal(success.calls(),0);
  const failed=fixture({targetedWatch:true});
  failed.release();
  await failed.completed;
  assert.equal(failed.calls(),1);
});


test('guest profile and shop start the full catalog only on relevant search intent',async()=>{
  for (const route of ['profile','shop']) {
    const x=fixture({route});
    const headerClick=new Event('click');
    Object.defineProperty(headerClick,'target',{value:{closest:()=>null}});
    x.doc.dispatchEvent(headerClick);
    assert.equal(x.calls(),0);
    const searchFocus=new Event('focusin');
    Object.defineProperty(searchFocus,'target',{value:{closest:selector=>selector.includes('#searchInput')?{}:null}});
    x.doc.dispatchEvent(searchFocus);
    await x.completed;
    assert.equal(x.calls(),1);
    assert.equal(x.timers.size,0);
  }
});
