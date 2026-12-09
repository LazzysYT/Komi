'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),origin='http://localhost:18966';
test('catalog snapshot uses a same-origin worker, accepts legacy data and recovers without it',{timeout:45000},async()=>{
  const http=require('node:http');
  let serveWorker=true;
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,origin);
    if(url.pathname==='/'){
      res.setHeader('content-type','text/html');
      res.setHeader('content-security-policy',"default-src 'self'; script-src 'self'; worker-src 'self'");
      return res.end('<!doctype html><script defer src="/anime-description.js"></script><script defer src="/poster-cache-client.js"></script><script defer src="/player-core.js"></script><script defer src="/home-release-shelves.js"></script><script defer src="/home-discovery.js"></script><script defer src="/komi-home-snapshot.js"></script><script defer src="/komi-public-catalog-cache.js?v=worker-test"></script>');
    }
    const name=url.pathname.slice(1);
    if(!['komi-public-catalog-cache.js','anime-description.js','poster-cache-client.js','player-core.js','komi-home-snapshot.js','home-release-shelves.js','home-discovery.js'].includes(name) ||
       (!serveWorker && req.headers['sec-fetch-dest']==='worker')){
      res.statusCode=404; return res.end();
    }
    res.setHeader('content-type','application/javascript; charset=utf-8');
    fs.createReadStream(path.join(root,name)).pipe(res);
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
  try{
    const page=await browser.newPage();
    const workers=[];
    page.on('worker',worker=>workers.push(worker.url()));
    await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'load'});
    const result=await page.evaluate(async()=>{
      const rows=Array.from({length:10491},(_,i)=>({id:String(i+1),title:'Title '+(i+1),year:new Date().getFullYear(),aired_on:i%5===0?new Date().getFullYear()+'-12-01':null,shikiRating:8+(i%10)/10,episodes:[{secret:'private'}]}));
      const db=await new Promise((resolve,reject)=>{
        const req=indexedDB.open('komi-public-catalog-v1',1);
        req.onupgradeneeded=()=>req.result.createObjectStore('catalog');
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
      });
      await new Promise((resolve,reject)=>{
        const tx=db.transaction('catalog','readwrite');
        tx.objectStore('catalog').put({version:4,savedAt:Date.now(),items:rows.slice(0,48)},'latest');
        tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error);
      });
      db.close();
      const cache=window.KomiPublicCatalogCache;
      const legacy=await cache.read();
      let sampleMatches=false;
      const same=JSON.stringify(window.KomiHomeSnapshot.sample(rows,KomiPlayerCore.titleReleaseYear,KomiPlayerCore.titleTypeLabel));
      const written=await cache.write(rows,items=>{sampleMatches=JSON.stringify(items)===same;});
      const clean=await cache.read();
      return {legacy:legacy.length,written,count:clean.length,last:clean.at(-1).title,privateField:clean[0].episodes.length,sampleMatches};
    });
    assert.deepEqual(result,{legacy:48,written:true,count:10491,last:'Title 10491',privateField:0,sampleMatches:true});
    assert.equal(workers.length,3);
    assert.ok(workers.every(url=>url.endsWith('/komi-public-catalog-cache.js?v=worker-test')));
    serveWorker=false;
    assert.equal(await page.evaluate(async()=> (await window.KomiPublicCatalogCache.read())?.length),10491);
  }finally{await browser.close(); await new Promise(resolve=>server.close(resolve));}
});
