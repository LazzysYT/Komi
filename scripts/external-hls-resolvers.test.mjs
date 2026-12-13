import test from 'node:test';
import assert from 'node:assert/strict';
import { createHlsResolver, createPartnerReader, matchesTitle, readPartnerConfig, validatePartnerHls } from './resolvers/approved-hls.mjs';
import { chooseForMissing, runResolve } from './sync-resolve-all.mjs';

const host='https://cdn.partner-fixtures.com', api='https://api.partner-fixtures.com/v1/episode';
const origin='https://komianime.online';
const providers=readPartnerConfig(JSON.stringify([{id:'studio-partner',endpoint:api,origins:[host],delivery:'direct-hls',permission:'fixture'}]));
const dest=host+'/abc/master.m3u8';
const validMaster='#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="dub",NAME="Melvoice",LANGUAGE="uk",DEFAULT=YES,URI="ua/index.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="dub",NAME="RU studio",LANGUAGE="ru",DEFAULT=NO,URI="ru/index.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=800000,CODECS="avc1.64001f,mp4a.40.2",AUDIO="dub"\nvideo/index.m3u8\n';
const child='#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4,\nseg0.m4s\n#EXTINF:4,\nseg1.m4s\n#EXTINF:4,\nseg2.m4s\n#EXT-X-ENDLIST\n';
const idRow={shikimori_id:58426,release_id:'release-a',episode:1,master:dest,playback_allowed:true,voice:{studio:'Fallback studio',lang:'ru'}};
const target={id:58426,year:2024,names:['Нокотан','Shikanoko Nokonoko'],episode:1};
function fixture(items=[idRow], options={}){
  const seen=[];
  const read=async (url,o={})=>{
    seen.push([url.href,o]);
    if(url.origin===new URL(api).origin) return JSON.stringify({items});
    if(options.bad?.(url,o)) throw Error('bad HLS object');
    if(o.method==='HEAD') return new Headers({'content-length':'1024'});
    return url.href===dest?(options.master??validMaster):(options.child??child);
  };
  return {seen,read,resolve:createHlsResolver({providers,read,origin})};
}
test('disabled by default; a feed needs an explicit HTTPS API, CDN and distribution approval record',()=>{
  assert.deepEqual(readPartnerConfig(undefined),[]);
  assert.throws(()=>readPartnerConfig('[{"id":"unsafe","delivery":"direct-hls","endpoint":"https://localhost/","permission":"x","origins":["https://cdn.partner-fixtures.com"]}]'));
  assert.throws(()=>readPartnerConfig('[{"id":"unsafe","delivery":"direct-hls","endpoint":"https://api.partner-fixtures.com/","origins":["https://cdn.partner-fixtures.com"]}]'));
});
test('ID wins; exact localized name and year can match only in absence of a provider ID',()=>{
  assert.equal(matchesTitle({shikimori_id:1,year:target.year,names:target.names},target),false);
  assert.equal(matchesTitle({year:2024,names:[' НОКОТАН! ']},target),true);
  assert.equal(matchesTitle({year:2023,names:target.names},target),false);
});
test('only actual manifest voices are recorded; checks media and does not follow redirects',async()=>{
  const {seen,resolve}=fixture();
  const result=await resolve(target);
  assert.deepEqual(result.matches[0].voices,[
    {studio:'Melvoice',lang:'uk',is_default:true},{studio:'RU studio',lang:'ru',is_default:false},
  ]);
  assert.equal(seen.filter(([u,o])=>o.method==='HEAD').length,12);
  assert.equal(new URL(seen[0][0]).searchParams.get('shikimori_id'),'58426');
  assert.equal(new URL(seen[0][0]).searchParams.get('episode'),'1');
  const calls=[];
  const read=createPartnerReader({interval:0,request:async(u,o)=>{
    calls.push(o);
    return new Response(validMaster,{headers:{'access-control-allow-origin':origin}});
  }});
  await read(new URL(dest),{origin});
  assert.equal(calls[0].redirect,'error');
});
test('copyright, geo, missing permission, wrong ID and ambiguous same-name releases make no CDN calls',async()=>{
  const {resolve,seen}=fixture([{...idRow,geo_blocked:true},{...idRow,copyright_blocked:true},{...idRow,playback_allowed:false},{...idRow,shikimori_id:555},
    {...idRow,shikimori_id:null,year:2024,names:target.names,release_id:'a'},
    {...idRow,shikimori_id:null,year:2024,names:target.names,release_id:'b'}]);
  const result=await resolve(target);
  assert.equal(result.matches.length,0);
  assert.equal(result.issues[0].code,'ambiguous_release');
  assert.equal(seen.length,1);
});
test('explicit missing child object, unauthorized origin, query tokens and live playlists are rejected',async()=>{
  for(const options of [
    {bad:u=>u.pathname.endsWith('/init.mp4')},
    {master:validMaster.replace('ua/index.m3u8','https://other.invalid/stream.m3u8')},
    {master:validMaster.replace('ua/index.m3u8','ua/index.m3u8?token=abc')},
    {child:child.replace('#EXT-X-ENDLIST','')},
    {child:child.replace('#EXT-X-ENDLIST','#EXT-X-KEY:METHOD=AES-128,URI="key"')},
  ]){
    const result=await fixture(undefined,options).resolve(target);
    assert.equal(result.matches.length,0);
    assert.equal(result.issues.length,1);
  }
});
test('raw media playlist accepts only exact supplied single-track data and CORS',async()=>{
  const raw=fixture(undefined,{master:child});
  const options={cdn:providers[0].origins,origin,read:raw.read,singleVoice:{lang:'uk',studio:'Melvoice'}};
  const resolved=await validatePartnerHls(dest,options);
  assert.equal(resolved.voices[0].lang,'uk');
  await assert.rejects(validatePartnerHls(dest,{...options,singleVoice:{lang:'unknown',studio:'Unknown'}}));
  const read=createPartnerReader({interval:0,request:async()=>new Response(child)});
  await assert.rejects(read(new URL(dest),{origin}),/CORS/);
});
test('bounded retries honor a long Retry-After without a rapid resubmission',async()=>{
  let calls=0;
  const read=createPartnerReader({interval:0,request:async()=> {
    calls++;return new Response('rate limited',{status:429,headers:{'retry-after':'90'}});
  }});
  await assert.rejects(read(new URL(dest)),e=>e.status===429);
  assert.equal(calls,1);
});
test('select one master per missing episode and do not combine incompatible studio lists',()=>{
  const m=(episode,provider,...langs)=>({episode,provider,voices:langs.map(lang=>({lang}))});
  assert.deepEqual(chooseForMissing([m(1,'x','uk'),m(2,'r','ru'),m(2,'u','uk'),m(3,'r','ru'),m(3,'mix','uk','ru')],new Set([1]))
    .map(x=>[x.episode,x.provider,x.voices.map(v=>v.lang)]),[[2,'u',['uk']],[3,'mix',['uk','ru']]]);
});
test('preview does not write; apply publishes only vacant episodes and honors a concurrent row',async()=>{
  const writes=[];
  const db={from:()=>({select:()=>({eq:()=>({not:async()=>({data:[{episode_number:1}]})})})}),
    rpc:async(name,args)=>{writes.push([name,args]);return {data:null}}};
  const targets=[{shikimori_id:58426,data:{title:'Нокотан',year:2024},touched_at:'time'}];
  const match=(ep)=>({provider:'partner',animeId:58426,episode:ep,master:dest,voices:[{studio:'Melvoice',lang:'uk',is_default:true}]});
  const resolve=async()=>({matches:[match(1),match(2)],issues:[]});
  const preview=await runResolve({db,resolve,targets,due:true});
  assert.equal(preview.verified,1);
  assert.equal(writes.length,0);
  const result=await runResolve({db,resolve,targets,apply:true,due:true});
  assert.equal(result.written,0);
  assert.deepEqual(writes.map(([n,a])=>[n,a.p_episode]),[['publish_external_anime_episode',2],['finish_external_stream_resolution',undefined]]);
});
