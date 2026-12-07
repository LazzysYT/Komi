'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../anicoin.js'),'utf8');
const start=src.indexOf('let shopPricingPending='),end=src.indexOf('function renderAniCoinShop(',start);
assert.ok(start>=0&&end>start);
const flushJobs=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 let calls=0,seq=0;
 const timers=new Map(),container={},context={
  currentView:'shop',currentUser:null,
  document:{getElementById(id){assert.equal(id,'mainContainer');return container;}},
  renderAniCoinShop(el){assert.equal(el,container);++calls;},
  setTimeout(fn,ms){assert.equal(ms,160);const id=seq++;timers.set(id,fn);return id;},
  clearTimeout(id){timers.delete(id);}
 };
 vm.createContext(context);
 vm.runInContext(src.slice(start,end),context);
 return {context,timers,get calls(){return calls;},req(){
  let resolve,reject;const p=new Promise((yes,no)=>{resolve=yes;reject=no;});
  return {resolve,reject,done:context.trackAniCoinPricing(p)};
 },tick(){for(const [id,fn] of timers){timers.delete(id);fn();}}};
}
test('guest catalogue paints once across three independently resolving revisions',async()=>{
 const f=fixture(),a=f.req(),b=f.req(),c=f.req();
 a.resolve(true);await a.done;assert.equal(f.timers.size,1);assert.equal(f.calls,0);
 b.resolve(true);await b.done;assert.equal(f.timers.size,1);assert.equal(f.calls,0);
 c.resolve(true);await c.done;assert.equal(f.timers.size,0);assert.equal(f.calls,1);
});
test('one slow revision cannot withhold another, and late success still paints',async()=>{
 const f=fixture(),ok=f.req(),slow=f.req(),bad=f.req();
 ok.resolve(true);bad.reject(Error('local fixture unavailable'));
 await flushJobs();assert.equal(f.calls,0);f.tick();assert.equal(f.calls,1);
 slow.resolve(true);await slow.done;assert.equal(f.calls,2);assert.equal(f.timers.size,0);
});
test('no deferred guest paint after leaving the shop, authenticated updates stay immediate',async()=>{
 const f=fixture(),ready=f.req(),slow=f.req();
 ready.resolve(true);await ready.done;
 f.context.currentView='catalog';f.tick();assert.equal(f.calls,0);
 slow.resolve(true);await slow.done;assert.equal(f.calls,0);
 f.context.currentView='shop';f.context.currentUser={authUserId:'local-user'};
 const signed=f.req(),other=f.req();
 signed.resolve(true);await signed.done;
 assert.equal(f.calls,1);assert.equal(f.timers.size,0);
 other.resolve(false);await other.done;assert.equal(f.calls,1);
});
