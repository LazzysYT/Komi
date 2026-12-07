'use strict';
const {SOURCE,KEY}=require('./_seo');
const {safeCard}=require('../komi-home-snapshot');
const {readBoundedJson}=require('./_bounded-json');
const caps={hero:5,recent:8,ranked:20,calendar:125};
const json=(res,status,value)=>{
 res.statusCode=status;
 res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('Cache-Control',status===200?'public, max-age=0, s-maxage=45, stale-while-revalidate=60':'no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.end(JSON.stringify(value));
};
module.exports=async (req,res)=>{
 if(process.env.KOMI_HOME_FEED_ENABLED!=='1')return json(res,404,{error:'disabled'});
 if(req.method!=='GET'){res.setHeader('Allow','GET');return json(res,405,{error:'method'});}
 const yearText=typeof req.query?.year==='string'?req.query.year:'';
 const year=Number(yearText), utcYear=new Date().getUTCFullYear();
 if(!/^\d{4}$/.test(yearText)||Math.abs(year-utcYear)>1)return json(res,400,{error:'year'});
 try{
  const url=new URL('/rest/v1/rpc/komi_public_home_feed_v1',SOURCE);
  url.searchParams.set('p_year',String(year));
  // The public response is the same for everyone. Do not forward cookies,
  // authorization headers, account identity or any client-selected projection.
  const response=await fetch(url,{signal:AbortSignal.timeout(1300),headers:{apikey:KEY,Accept:'application/json'}});
  if(!response.ok)throw new Error('upstream status');
  const result=await readBoundedJson(response,230000);
  if(!Array.isArray(result)||result.length>159)throw new Error('upstream shape');
  const sections={hero:new Set(),recent:new Set(),ranked:new Set(),calendar:new Set()};
  const rows=new Map();
  for(const row of result){
   if(!Object.hasOwn(sections,row?.shelf))throw new Error('upstream shelf');
   const card=safeCard(row.data||{});
   if(!card||card.id!==String(row.shikimori_id)||sections[row.shelf].has(card.id))throw new Error('upstream card');
   sections[row.shelf].add(card.id);
   if(sections[row.shelf].size>caps[row.shelf])throw new Error('incomplete feed');
   rows.set(card.id,card);
  }
  if(sections.ranked.size<12)throw new Error('incomplete ranking');
  return json(res,200,{
   version:1,issuedAt:Date.now(),
   railIds:[...new Set([...sections.ranked,...sections.recent])],
   calendarIds:[...sections.calendar],
   rows:[...rows.values()].sort((a,b)=>Number(a.id)-Number(b.id))
  });
 }catch{return json(res,503,{error:'catalog_feed_unavailable'});}
};
