'use strict';
// One read-only capture for the protected experiment. Never a request-time
// catalog scan or a cron job. This file is not a production data source.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {read}=require('../api/_seo');
const root=path.join(__dirname,'..');
const context=vm.createContext({});
for(const name of ['player-core.js','home-release-shelves.js','home-discovery.js','komi-home-snapshot.js','komi-home-seed.js'])
 vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),context,{filename:name});
(async()=>{
 const records=[];
 let cursor=0;
 for(let page=0;page<32;page++){
  const rows=await read('komi_catalog_cards',{select:'shikimori_id,data,updated_at',shikimori_id:'gt.'+cursor,order:'shikimori_id.asc',limit:1000});
  if(!rows.length)break;
  for (const row of rows) {
   const id=Number(row.shikimori_id);
   if(!Number.isSafeInteger(id)||id<=cursor||!row.data||typeof row.data!=='object'||Array.isArray(row.data)) throw new Error('Invalid catalog batch');
   cursor=id;
   records.push({...row.data,id:String(id),shikimoriId:id,komiCardUpdatedAt:row.updated_at,episodes:[]});
  }
  if(page===31)throw new Error('Incomplete catalog capture');
 }
 if(records.length<8000)throw new Error('Incomplete public catalog capture');
 const now=Date.now();
 const candidate=context.KomiHomeDiscovery.publicFeedCandidates(records,now);
 const byId=new Map(records.map(record=>[String(record.id),record]));
 const calendar=records.filter(a=>{
  const t=Date.parse(a.nextEpisodeAt||a.next_episode_at||a.nextEpisodeDate||'');
  return Number.isFinite(t)&&now<t&&t<=now+14*86400000;
 });
 if(calendar.length>125) throw new Error('Unexpected calendar size');
 const unique=new Set([...candidate,...calendar,...Array.from(context.KomiHomeSeed,a=>byId.get(String(a.id))).filter(Boolean)]);
 const rows=records.filter(record=>unique.has(record)).map(a=>context.KomiHomeSnapshot.safeCard({
  ...a,nextEpisodeAt:a.nextEpisodeAt||a.next_episode_at||a.nextEpisodeDate||''
 }));
 const result={version:1,issuedAt:now,total:records.length,railIds:candidate.map(a=>a.id),calendarIds:calendar.map(a=>a.id),rows};
 const body=JSON.stringify(result);
 if(Buffer.byteLength(body)>160000||!candidate.length||rows.some(row=>!row))throw new Error('Unexpected snapshot');
 fs.writeFileSync(process.argv[2],body+'\n');
 console.log(JSON.stringify({sourceRecords:records.length,shelfRecords:candidate.length,calendarRecords:calendar.length,selected:rows.length,bytes:Buffer.byteLength(body),issuedAt:new Date(now).toISOString()}));
})().catch(err=>{console.error(err.message);process.exitCode=1;});
