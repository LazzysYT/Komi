'use strict';
// Capture one verified public response for the local browser benchmark.
// The endpoint, rollout flag and payload parser are the release implementation.
const fs=require('node:fs/promises');
const feed=require('../api/home-feed');
const {read}=require('../api/_seo');
(async()=>{
 const output=process.argv[2];
 if(!output||process.env.KOMI_HOME_FEED_ENABLED!=='1')throw Error('Feed config required');
 const year=String(new Date().getUTCFullYear());
 // Connect outside the measured browser run. The release handler keeps
 // its normal deadline; this setup does not mask incomplete responses.
 await read('komi_catalog_cards',{select:'shikimori_id',limit:1},{timeoutMs:10000});
 for(let trial=0;trial<3;trial++){
  let body='';
  const res={statusCode:0,setHeader(){},end(value){body=value;}};
  await feed({method:'GET',query:{year}},res);
  if(res.statusCode===200){
   const data=JSON.parse(body);
   if(data.version!==1||data.railIds?.length<12||data.rows?.length>158||!data.rows?.length)throw Error('Malformed public feed');
   await fs.writeFile(output,body);
   console.log('Verified live public feed for Lighthouse: %d bounded rows',data.rows.length);
   return;
  }
  if(trial<2&&res.statusCode===503)await new Promise(resolve=>setTimeout(resolve,900));
  else throw Error('Public feed for Lighthouse returned HTTP '+res.statusCode);
 }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
