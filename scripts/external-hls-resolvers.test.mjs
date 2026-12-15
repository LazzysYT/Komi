import test from 'node:test';
import assert from 'node:assert/strict';
import { createHlsResolver, createPartnerReader, matchesTitle, readPartnerConfig, validatePartnerHls } from './resolvers/approved-hls.mjs';
import {matchVost,checkVost} from './resolvers/direct.mjs';
import {scan,append} from './resolvers/scan.mjs';
import {r2Storage,storageLimitBytes} from './publish-multivoice.mjs';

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

const card={anime_id:42,title:'Монстр',original_title:'Monster',release_year:'2004',release_type:'tv',seasons:{1:75}};
const show={id:11,title:'Монстр / Monster [1-75 из 75]',year:2004,type:'ТВ'};
test('exact title, format and year must identify a single card and release',()=>{
  assert.equal(matchVost([card],[show]).get(42),11);
  assert.equal(matchVost([card,{...card,anime_id:43}],[show]).size,0);
  assert.equal(matchVost([card],[show,{...show,id:12}]).get(42),null);
  for(const bad of [{year:2024},{type:'OVA'},{title:'Monster 2'}])
    assert.equal(matchVost([card],[{...show,...bad}]).size,0);
});
test('MP4 must be HTTPS, seekable, nonempty and on the provider CDN',async()=>{
  const head=async(u,o)=>{
    assert.equal(o.method,'HEAD');assert.equal(o.origin,origin);assert.equal(u.protocol,'https:');
    return new Headers({'content-length':'20000','content-type':'video/mp4','accept-ranges':'bytes'});
  };
  const path='http://video.animetop.info/720/123.mp4';
  assert.equal(await checkVost(path,head),path.replace('http:','https:'));
  for(const bad of [path+'?key=test',path.replace('.info','.info.invalid'),path.replace('mp4','html')])
    await assert.rejects(checkVost(bad,head));
  await assert.rejects(checkVost(path,async()=>new Headers()));
});
test('append forwards separate Ukrainian source and honors a concurrent insert',async()=>{
  const db={rpc:async(name,args)=>{
    assert.equal(name,'append_direct_voice');
    assert.deepEqual(args,{p_anime_id:42,p_episode:2,p_url:dest,p_lang:'uk',p_studio:'Melvoice'});
    return {data:false};
  }};
  assert.equal(await append(db,42,{episode:2,master:dest,voices:[{lang:'uk',studio:'Melvoice'}]}),false);
});
test('catalog preview skips protected episodes without any publication',async()=>{
  const chain={select:()=>chain,in:()=>chain,order:()=>chain,range:()=>({data:[{anime_id:42,episode_number:1,source_type:'self_hosted'}]})};
  const result=await scan({db:{from:()=>chain},catalog:[card],index:{shows:[show],releases:[],issues:[]},providers:[],target:42,episode:1,limit:1});
  assert.equal(result.checked,1);
  assert.equal(result.written,0);
});
test('only an exact R2 endpoint uses a hard 9 GB ceiling instead of the Supabase limit',()=>{
  const env={MEDIA_S3_BUCKET:'komi-self-hosted',MEDIA_S3_ENDPOINT:'https://'+'1'.repeat(32)+'.r2.cloudflarestorage.com'};
  assert.equal(storageLimitBytes(env),9_000_000_000);
  assert.equal(storageLimitBytes({...env,MEDIA_MAX_STORAGE_GB:'10'}),9_000_000_000);
  assert.equal(storageLimitBytes({...env,MEDIA_MAX_STORAGE_GB:'4.5'}),4_500_000_000);
  assert.equal(storageLimitBytes({...env,MEDIA_S3_ENDPOINT:env.MEDIA_S3_ENDPOINT+'/unexpected'}),850_000_000);
  for(const suffix of ['.invalid','/path','?endpoint=bad']) assert.equal(r2Storage({...env,MEDIA_S3_ENDPOINT:env.MEDIA_S3_ENDPOINT+suffix}),false);
});

test('a studio name contained only in the title is not a Ukrainian dub',async()=>{
  const {nyaaAssets}=await import('./dub-release-search.mjs');
  const xml='<rss><channel><item><title>[Other] Kunoichi Tsubaki no Mune no Uchi - 13 [1080p]</title><link>https://nyaa.si/download/42.torrent</link><seeders>2</seeders></item></channel></rss>';
  assert.deepEqual(nyaaAssets(xml,{id:50338,title:'Kunoichi Tsubaki no Mune no Uchi'},{kind:'audio',lang:'uk',labels:['UKR']}),[]);
});
