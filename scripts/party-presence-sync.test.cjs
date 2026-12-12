'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');

test('pending or failed avatar refresh never interrupts guest room sync; a failed room read still pauses',async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../watch-party.js'),'utf8');
  const poll=source.slice(source.indexOf('    async function poll()'),source.indexOf('    function onMediaReady()'));
  let readFails=false, applied=0, pauses=0, refreshes=0, requests=0, rejectPresence;
  const context={
    isActive:()=>true,sampling:false,host:false,partyHeartbeat:0,performance:{now:()=>20000},
    navigator:{onLine:true},chatStatus:{textContent:""},chatRevision:0,chatWrites:0,room:{id:'room'},partyRoom:null,roomOnline:false,
    status:{textContent:''},sampleAt:0,partyTimer:null,lastQueueRefresh:20000,lastPresenceRefresh:0,presencePending:false,
    async partyCall(){if(readFails)throw Error('room unavailable');return {};},
    partyPresenceCall(){requests++;return new Promise((_resolve,reject)=>{rejectPresence=reject;});},
    refreshSyncBadge(){refreshes++;},applyState(){applied++;},setTimeout(){},loadedOption:{kind:'video'},
    pauseRoomVideo(){pauses++;},console:{warn(){}},
  };
  const run=vm.runInNewContext(poll+'\npoll',context);
  await run();
  await run();
  assert.equal(requests,1);
  assert.equal(applied,2);
  assert.equal(context.roomOnline,true);
  rejectPresence(Error('avatars unavailable'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(context.presencePending,false);
  assert.equal(context.roomOnline,true);
  assert.equal(pauses,0);
  readFails=true;
  await run();
  assert.equal(context.roomOnline,false);
  assert.equal(refreshes,1);
  assert.equal(pauses,1);
});
