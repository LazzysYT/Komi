'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const fs=require('node:fs/promises');
const path=require('node:path');
let chromium;
try { ({chromium}=require('playwright')); } catch {}
const catalog=require('../api/catalog');
const root=path.resolve(__dirname,'..');
const poster=id=>'https://shikimori.io/uploads/poster/animes/'+id+'/cover.jpeg';
const rows=Array.from({length:62},(_,i)=>({shikimori_id:7001+i,data:{title:'Тайтл '+i,poster:poster(7001+i),year:2026,shikiRating:8}}));
const pixel=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');

test('catalog warms only the next visible strip, reuses each image, and honors data saver', {skip:!chromium,timeout:42000}, async()=>{
  const original=global.fetch;
  global.fetch=async url=>{
    assert.match(new URL(url).pathname,/^\/rest\/v1\/komi_catalog_(?:first_screen|cards)$/);
    return {ok:true,json:async()=>rows.slice(0,48)};
  };
  const server=createServer(async(req,res)=>{
    const u=new URL(req.url,'http://localhost');
    if(u.pathname==='/catalog')return catalog(req,res);
    const file=path.resolve(root,'.'+u.pathname);
    if (!file.startsWith(root+path.sep))return res.writeHead(404).end();
    try {
      res.setHeader('Content-Type',{'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'}[path.extname(file)]||'application/octet-stream');
      res.end(await fs.readFile(file));
    } catch {res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let b;
  try {
    b=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROME||process.env.KOMI_CHROMIUM||undefined});
    for(const [width,saveData] of [[390,false],[1440,false],[390,true]]) {
      const page=await b.newPage({viewport:{width,height:850}});
      const requests=new Map();
      const first=width<768?7025:7049;
      const max=width<768?4:6;
      if(saveData)await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true,effectiveType:'4g'},configurable:true}));
      let active=0, peak=0;
      await page.route('https://**/*',async route=>{
        const src=new URL(route.request().url());
        const raw=src.hostname==='wsrv.nl'&&src.searchParams.get('url');
        const id=Number(raw&&new URL(raw).pathname.match(/\/animes\/(\d+)\/cover\.jpeg$/)?.[1]);
        if(!id) return route.abort();
        requests.set(id,(requests.get(id)||0)+1);
        if(id>=first&&id<first+max){active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,100));active--;}
        return route.fulfill({status:200,contentType:'image/gif',body:pixel,headers:{'Cache-Control':'no-store'}});
      });
      await page.goto('http://127.0.0.1:'+server.address().port+'/catalog');
      await page.evaluate(data=>{
        animeList=data.map(r=>({...r.data,id:String(r.shikimori_id)}));
        currentView='catalog';catalogInitialLoadComplete=true;catalogInitialLoadFailed=false;
        komiCatalogSearchReady=komiHomeCatalogReady=komiCatalogDubsLive=true;render();
      },rows);
      await page.waitForTimeout(230);
      assert.equal([...requests.keys()].filter(id=>id>=first).length,0,'far from the load-more control, no speculative downloads');
      await page.locator('#komiCatalogMore').scrollIntoViewIfNeeded();
      if(saveData){
        await page.waitForTimeout(750);
        assert.equal([...requests.keys()].filter(id=>id>=first).length,0,'data saver does not speculate');
      } else {
        await page.waitForFunction(({first,max})=>
          performance.getEntriesByType('resource').filter(e=>{
            const url=new URL(e.name);const source=url.searchParams.get('url');
            const id=Number(source&&new URL(source).pathname.match(/\/animes\/(\d+)\/cover\.jpeg$/)?.[1]);
            return id>=first&&id<first+max;
          }).length===max,{first,max},{timeout:4500});
        assert.equal(peak,2);
        assert.equal([...requests.keys()].filter(id=>id>=first).length,max,'only the leading strip of the next batch is warmed');
        await page.getByRole('button',{name:/Показать ещё/}).click();
        for(let id=first;id<first+max;id++) {
          const card=page.locator('[data-komi-anime-id="'+id+'"] img');
          assert.equal(await card.evaluate(img=>img.naturalWidth),1,'already decoded when the card appears');
          assert.equal(requests.get(id),1,'no repeat network request even with no-store');
        }
      }
      await page.close();
    }
  } finally {global.fetch=original;await b?.close();await new Promise(r=>server.close(r));}
});
