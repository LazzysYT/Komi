'use strict';
// Capture one verified public response for the local browser benchmark.
// The endpoint, rollout flag and payload parser are the release implementation.
const fs=require('node:fs/promises');
const feed=require('../api/home-feed');
const catalog=require('../api/catalog');
const {read}=require('../api/_seo');
(async()=>{
 const output=process.argv[2];
 if(!output||process.env.KOMI_HOME_FEED_ENABLED!=='1')throw Error('Feed config required');
 const year=String(new Date().getUTCFullYear());
 // Connect outside the measured browser run. The release handler keeps
 // its normal deadline; this setup does not mask incomplete responses.
 await read('komi_catalog_cards',{select:'shikimori_id',limit:1},{timeoutMs:10000});
 for(let trial=0;trial<6;trial++){
  let body='';
  const res={statusCode:0,setHeader(){},end(value){body=value;}};
  await feed({method:'GET',query:{year}},res);
  if(res.statusCode===200){
   const data=JSON.parse(body);
   if(data.version!==1||data.railIds?.length<12||data.rows?.length>158||!data.rows?.length)throw Error('Malformed public feed');
   await fs.writeFile(output,body);
   console.log('Verified live public feed for Lighthouse: %d bounded rows',data.rows.length);
   break;
  }
  if(trial<5&&res.statusCode===503)await new Promise(resolve=>setTimeout(resolve,900*(trial+1)));
  else throw Error('Public feed for Lighthouse returned HTTP '+res.statusCode);
 }
 // Capture the actual built catalog SSR response with live public records.
 // Do not benchmark an empty shell or substitute synthetic data.
 const catalogOutput=process.argv[3];
 if(catalogOutput){
  for(let trial=0;trial<5;trial++){
   let body='';
   const res={statusCode:0,setHeader(){},end(value){body=value;}};
   await catalog({method:'GET',url:'/catalog',query:{}},res);
   if(res.statusCode===200){
    if(typeof body!=='string'||!body.includes('data-komi-ordered-catalog')||!body.includes('id="komiCatalogBootRecords"')||!body.includes('komi.catalog-first-paint.css'))
     throw Error('Catalog benchmark requires actual built, ordered SSR cards');
    await fs.writeFile(catalogOutput,body);
    console.log('Verified built catalog SSR for Lighthouse: %d bytes',Buffer.byteLength(body));
    break;
   }
   if(trial<4&&res.statusCode===503)await new Promise(resolve=>setTimeout(resolve,1000*(trial+1)));
   else throw Error('Catalog SSR for Lighthouse returned HTTP '+res.statusCode);
  }
 }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
