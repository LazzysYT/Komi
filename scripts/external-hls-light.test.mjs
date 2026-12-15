import assert from 'node:assert/strict';
import {test} from 'node:test';
import {LIGHT_LIMITS,lightScan} from './resolvers/light-scan.mjs';
import {indexes} from './resolvers/catalogs.mjs';
import {russian} from './resolvers/direct.mjs';

const noURL='https://does-not-exist.invalid';
const target=(id,episodes=[1,2])=>({anime_id:id,touched_at:'2026-12-15T00:00:00.000Z',data:{title:'Fixture '+id,year:2026,type:'tv',
  episodes:episodes.map(number=>({season:1,number}))}});
const json=value=>Response.json(value);
function dbFixture(jobs,existing=[],{links=[],linkError=null}={}){
  const calls=[];
  const db={
    async rpc(name,args){calls.push([name,args]);return {data:true};},
    from(table){
      const input={};
      const order=[];
      const query={select(columns){input.select=columns;return query;},in(key,values){input[key]=values;return query;},
        lte(key,stamp){assert.equal(key,'next_attempt_at');assert.ok(Number.isFinite(Date.parse(stamp)));return query;},
        order(key,opts){order.push([key,opts??{}]);return query;},
        gt(key,from){assert.equal(key,'anime_id');input.cursor=from;return query;},
        async limit(limit){
          assert.equal(table,'external_stream_resolution_jobs');
          calls.push(input.cursor===undefined?['newestDue',limit,order]:['cursorDue',limit,input.cursor,order]);
          const ordered=input.cursor===undefined?[...jobs].sort((a,b)=>b.touched_at.localeCompare(a.touched_at)):
            jobs.filter(j=>j.anime_id>input.cursor).sort((a,b)=>a.anime_id-b.anime_id);
          return {data:ordered.slice(0,limit).map(({anime_id,touched_at})=>({anime_id,touched_at}))};
        },
        then(resolve){
          if(table==='anime_catalog'){
            calls.push(['titleIds',input.shikimori_id]);
            return resolve({data:jobs.filter(job=>input.shikimori_id.includes(job.anime_id))
              .map(job=>({shikimori_id:job.anime_id,data:job.data}))});
          }
          if(table==='stream_season_links'){
            calls.push(['seasonLinks',input.anime_id]);
            return resolve({data:links.filter(row=>input.anime_id.includes(Number(row.anime_id))),error:linkError});
          }
          assert.equal(table,'anime_episodes');
          const {select,...filters}=input;
          calls.push(['episodes',filters]);
          return resolve({data:existing.map(row=>({master_m3u8_url:'https://media.example/master.m3u8',...row}))});
        }};
      return query;
    },
  };
  return {db,calls};
}
const fixtureOptions={feeds:[],wait:async()=>{},log:()=>{}};

test('small due run reads only four targeted titles and a single recent page, never treats sample absence as a negative',async()=>{
  const f=dbFixture([target(10,[1,2,4,7]),target(20),target(30),target(40),target(50)]);
  const urls=[];
  const stats=await lightScan({...fixtureOptions,db:f.db,apply:true,request:async url=>{
    urls.push(url.href);
    return json([]);
  }});
  assert.deepEqual(f.calls,[
    ['newestDue',4,[['touched_at',{ascending:false}],['anime_id',{}]]],
    ['titleIds',[10,20,30,40]],
    ['seasonLinks',[10,20,30,40]],
    ['episodes',{anime_id:[10,20,30,40],episode_number:[7,4,2,1]}],
  ]);
  assert.equal(stats.notInRecentSample,4);
  assert.equal(stats.deferred,4);
  assert.equal(stats.requests,1);
  assert.equal(urls.length,1);
  assert.equal(new URL(urls[0]).pathname,'/api/v1/anime/releases/latest');
});

test('new jobs are selected ahead of unresolved old rows without touching their status',async()=>{
  const old=Array.from({length:8},(_,i)=>target(100+i));
  const fresh={...target(81),touched_at:'2026-12-16T00:00:00.000Z'};
  const f=dbFixture([...old,fresh]);
  await lightScan({...fixtureOptions,db:f.db,request:async()=>json([]),apply:true,limit:2});
  assert.deepEqual(f.calls[1],['titleIds',[81,100]]);
  assert.ok(!f.calls.some(([n])=>n==='finish_external_stream_resolution'));
});

test('explicit cursor traverses older due rows in a fixed bounded window without mutating them',async()=>{
  const f=dbFixture([target(10),target(20),target(30),target(40)]);
  const stats=await lightScan({...fixtureOptions,db:f.db,request:async()=>json([]),limit:2,cursor:10});
  assert.deepEqual(f.calls.slice(0,2),[['cursorDue',2,10,[['anime_id',{}]]],['titleIds',[20,30]]]);
  assert.equal(stats.nextId,30);
  assert.ok(!f.calls.some(([n])=>n==='finish_external_stream_resolution'));
});

test('checks real season mappings once; secondary and non-self season 1 links are never published',async()=>{
  const links=[{anime_id:10,season_number:1,stream_anime_id:99},
    {anime_id:20,season_number:1,stream_anime_id:20},{anime_id:20,season_number:2,stream_anime_id:30},
    {anime_id:30,season_number:1,stream_anime_id:30}];
  const f=dbFixture([target(10),target(20),target(30)],[],{links});
  const stats=await lightScan({...fixtureOptions,db:f.db,apply:true,request:async()=>json([])});
  assert.equal(stats.ambiguousSeasonLinks,2);
  assert.deepEqual(f.calls.filter(([n])=>n==='seasonLinks'),[['seasonLinks',[10,20,30]]]);
  assert.deepEqual(f.calls.find(([n])=>n==='episodes')[1].anime_id,[30]);
  assert.equal(stats.deferred,3);
  assert.ok(!f.calls.some(([n])=>n==='finish_external_stream_resolution'||n==='append_direct_voice'));
});

test('season mapping read failure stops before any external fetch or DB mutation',async()=>{
  const f=dbFixture([target(10)],[],{linkError:{code:'fixture'}});
  await assert.rejects(lightScan({...fixtureOptions,db:f.db,apply:true,request:async()=>assert.fail('unexpected fetch')}),
    /Read stream season mappings failed/);
  assert.deepEqual(f.calls.map(([n])=>n),['newestDue','titleIds','seasonLinks']);
});

test('unavailable recent provider does not dequeue jobs or call an AnimeVost mirror',async()=>{
  const f=dbFixture([target(10)]);
  const urls=[];
  const stats=await lightScan({...fixtureOptions,db:f.db,apply:true,request:async url=>{
    urls.push(url.href);
    return new Response('',{status:403});
  }});
  assert.equal(stats.aniLiberty,'unavailable');
  assert.equal(stats.notInRecentSample,0);
  assert.equal(stats.deferred,1);
  assert.ok(urls.every(x=>new URL(x).hostname==='aniliberty.top'));
  assert.ok(!f.calls.some(([n])=>n==='finish_external_stream_resolution'));
});

test('enforces a global fetch budget including retries, provider manifest attempts and feed reads',async()=>{
  const f=dbFixture([target(10),target(20),target(30),target(40)]);
  const loads=[];
  const providers=[1,2,3,4].map(i=>({id:'fixture-'+i,api:'https://provider'+i+'.example/items',origins:new Set(['https://media.example'])}));
  const feeds=[1,2,3].map(i=>({kind:'video',url:new URL('https://feed'+i+'.example/source'),origins:new Set(['https://feed'+i+'.example'])}));
  const stats=await lightScan({...fixtureOptions,db:f.db,apply:true,providers,feeds,request:async u=>{
    loads.push(new URL(u).hostname);
    return loads.length===1?json([]):new Response('',{status:503});
  }});
  assert.equal(loads.length,LIGHT_LIMITS.requests);
  assert.equal(stats.requests,loads.length);
  assert.ok(!loads.some(h=>/^provider[34]|^feed[23]|animevost/.test(h)));
  assert.equal(stats.deferred,4);
  assert.ok(!f.calls.some(([n])=>n==='finish_external_stream_resolution'));
});

test('dry run, partly covered titles and superseded queue versions are not falsely acknowledged',async()=>{
  const seen=[1,2,3].map(n=>({anime_id:7,episode_number:n,source_type:'external_hls',episode_voices:[{lang:'ru'},{lang:'uk'}]}));
  const request=async()=>{throw Error(noURL)};
  for(const [apply,episodeList,complete] of [[false,[1,2],false],[true,[1,2,3],false],[true,[1,2],true]]){
    const f=dbFixture([target(7,episodeList)],seen);
    const stats=await lightScan({...fixtureOptions,db:f.db,apply,request});
    assert.equal(stats.requests,0);
    assert.equal(stats.completed,+complete);
    assert.deepEqual(f.calls.filter(([name])=>name==='finish_external_stream_resolution'),
      complete?[['finish_external_stream_resolution',{p_anime_id:7,p_touched_at:'2026-12-15T00:00:00.000Z'}]]:[]);
  }
});

test('an eligible verified HLS result is reported but never published in dry run',async()=>{
  const f=dbFixture([target(10,[1])],[{anime_id:10,episode_number:1,source_type:'external_hls',
    episode_voices:[{lang:'ru'}]}]);
  const providers=[{id:'fixture-studio',api:'https://partner.example/items',origins:new Set(['https://media.example'])}];
  const request=async url=>{
    if(url.hostname==='partner.example') return json({items:[{shikimori_id:10,release_id:'exact',episode:1,
      master:'https://media.example/index.m3u8',playback_allowed:true,voice:{studio:'UA fixture',lang:'uk'}}]});
    if(url.pathname.endsWith('.m3u8')) return new Response('#EXTM3U\n#EXTINF:4,\nseg.m4s\n#EXT-X-ENDLIST\n',
      {headers:{'access-control-allow-origin':'*'}});
    return new Response('',{headers:{'access-control-allow-origin':'*','content-length':'200'}});
  };
  const stats=await lightScan({...fixtureOptions,db:f.db,providers,request});
  assert.equal(stats.verified,1);
  assert.equal(stats.written,0);
  assert.equal(stats.completed,0);
  assert.deepEqual(f.calls.map(([name])=>name),['newestDue','titleIds','seasonLinks','episodes']);
});

test('AnimeVost is allowed only with positive proof of AniLiberty absence and never if an AniLiberty release exists',async()=>{
  let calls=0;
  const request=async url=>{
    calls++;
    const h=new URL(url).hostname;
    if(h==='aniliberty.top') return json({shikimori:{id:10},episodes:[]});
    if(h==='api.animevost.org') return json([{name:'1 серия',hd:'https://video.animetop.info/1/2.mp4'}]);
    return new Response('',{headers:{'content-type':'video/mp4','content-length':'42','accept-ranges':'bytes',
      'access-control-allow-origin':'https://komianime.online'}});
  };
  const card={anime_id:10,seasons:{1:1}};
  await russian(card,null,14,[1],{request});
  assert.equal(calls,0);
  assert.equal((await russian(card,55,14,[1],{request,libertyAbsent:true})).matches.length,0);
  assert.equal(calls,1,'only the AniLiberty release request was allowed');
  const allowed=await russian(card,null,14,[1],{request,libertyAbsent:true});
  assert.equal(allowed.matches[0].provider,'AnimeVost');
  assert.equal(calls,3);
});

test('full index proves absence only after complete canonical pagination, keeping blocked release IDs present',async()=>{
  const f=async(url,opts)=>json(url.hostname==='aniliberty.top'?
    {data:[{id:1,shikimori:{id:20},is_blocked_by_geo:true}],meta:{pagination:{total_pages:1}}}:
    {data:[]});
  const all=await indexes({read:async(url,opts)=>await (await f(url,opts)).text()});
  assert.equal(all.libertyComplete,true);
  assert.deepEqual([...all.libertyIds],[20]);
  assert.equal(all.releases.length,0);
  const partial=await indexes({latest:true,read:async(url,opts)=>await (await f(url,opts)).text()});
  assert.equal(partial.libertyComplete,false);
  const orphan=await indexes({read:async url=>JSON.stringify(url.hostname==='aniliberty.top'?
    {data:[{id:1}],meta:{pagination:{total_pages:1}}}:{data:[]})});
  assert.equal(orphan.libertyComplete,false);
});
