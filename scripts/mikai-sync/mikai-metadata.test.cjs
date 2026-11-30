'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {makeMikaiMetadataClient} = require('./mikai-metadata.cjs');
const mk = v => Response.json(v);
const teams = [{id:42,name:'Хвиля'}];
const start = '2026-11-29T12:00:00Z', tie = '2026-11-29T12:00:05Z', next = '2026-11-29T12:00:06Z';
function title(mal=5114,licensed=false) {
  return {ok:true,result:{anime:{ids:{mal,mikai:32,slug:'alhimik'},titles:{ua:'Алхімік'}},licensed,
    license:{licensedBy:'Fixture',link:'https://video.example.test'},releases:[{
      id:'t_42:voice',kind:'voice',teams,episodesCount:1,lastEpisode:1.5,updatedAt:tie,
      episodes:[{number:1,sources:[{provider:'moon',embedUrl:'https://video.example.test'}]},{number:1.5}]
    },{
      id:'t_42:sub',kind:'sub',teams,episodesCount:1,lastEpisode:1,
      episodes:[{number:1,sources:[{embedUrl:'https://untrusted.example.test'}]}]
    }]}};
}
function client(responses,now=Date.parse(start)) {
  const requests = [], delays = [];
  const api = makeMikaiMetadataClient({now:()=>now,sleep:async ms=>{delays.push(ms);now+=ms;},
    fetchImpl: async (url,options)=>{requests.push([url,options]);return responses.shift();}});
  return {api,requests,delays,advance:ms=>{now+=ms;}};
}
test('exact numeric MAL identity, Ukrainian tracks, and Mikai attribution without copying playable URLs',async()=>{
  const {api,requests} = client([mk(title()),mk(title())]);
  await assert.rejects(api.titleByMalId('5114'),/numeric MAL/);
  const summary = await api.titleByMalId(5114);
  assert.equal(requests[0][0].href,'https://api.mikai.me/public/v1/anime/mal:5114/player?episodes=false');
  assert.equal(requests[0][1].redirect,'error');
  assert.equal(requests[0][1].headers.Authorization,undefined);
  assert.equal(summary.link,'https://mikai.me/anime/32-alhimik');
  assert.deepEqual(summary.releases.map(x=>[x.kind,x.language,x.teams]),[['voice','uk',teams],['sub','uk',teams]]);
  assert.equal(summary.releases[0].reportedEpisodeNumbers,undefined);
  const full = await api.titleByMalId(5114,{includeEpisodes:true});
  assert.deepEqual(full.releases[0].reportedEpisodeNumbers,[1,1.5]);
  assert.doesNotMatch(JSON.stringify([summary,full]),/example\.test|embedUrl|playable|adfree/i);
});
test('mismatched IDs, absent titles, and explicit licenses do not show translated release availability',async()=>{
  const {api}=client([mk(title(42)),new Response(null,{status:404}),mk(title(5114,true))]);
  await assert.rejects(api.titleByMalId(5114),/identity/);
  assert.equal(await api.titleByMalId(5114),null);
  const licensed=await api.titleByMalId(5114);
  assert.equal(licensed.licensed,true);
  assert.deepEqual(licensed.releases,[]);
});
const row = (num, publishedAt, kind='voice', provider='moon') => ({anime:{ids:{mal:5114,mikai:32}},
  releaseId:'t_42:'+kind,kind,teams,episode:num,publishedAt,provider,embedUrl:'https://video.example.test'});
const page = (n,pages,result) => mk({ok:true,page:n,pages,result});
test('ascending feed resumes with same cursor anchor and deduplicates provider duplicates at the boundary',async()=>{
  const {api,requests}=client([
    page(1,2,[row(1,tie),row(1,tie,'voice','ashdi')]),
    page(2,2,[row(2,tie),row(3,next)]),
    page(1,2,[row(2,tie),row(3,next)]),
    page(2,2,[row(4,next,'sub')])
  ]);
  const one=await api.readUpdatesPage({since:start},{limit:2});
  assert.deepEqual(one.events.map(x=>x.episode),[1]);
  assert.equal(one.more,true);
  await assert.rejects(api.readUpdatesPage(one.next,{limit:8}),/checkpoint/);
  const two=await api.readUpdatesPage(JSON.parse(JSON.stringify(one.next)),{limit:2});
  assert.deepEqual(two.events.map(x=>x.episode),[2,3]);
  assert.equal(two.next.since,'2026-11-29T12:00:06.000Z');
  assert.equal(requests[0][0].searchParams.get('since'),requests[1][0].searchParams.get('since'));
  assert.equal(requests[1][0].searchParams.get('page'),'2');
  const three=await api.readUpdatesPage(two.next,{limit:2});
  assert.deepEqual(three.events,[]);
  const four=await api.readUpdatesPage(three.next,{limit:2});
  assert.equal(four.events[0].episode,4);
  assert.equal(four.events[0].language,'uk');
  assert.equal(four.events[0].kind,'sub');
  assert.doesNotMatch(JSON.stringify(four),/example\.test|embedUrl/);
});
test('failing or out-of-order feed never changes caller checkpoint',async()=>{
  const cursor={since:start};
  const {api}=client([page(1,1,[row(1,next),row(2,tie)]),page(1,1,[row(1,'2026-02-30T00:00:00Z')])]);
  await assert.rejects(api.readUpdatesPage(cursor),/timestamp/);
  await assert.rejects(api.readUpdatesPage(cursor),/timestamp/);
  assert.deepEqual(cursor,{since:start});
});
test('rate limit blocks more requests until Retry-After; successful calls are paced and serialized',async()=>{
  const {api,requests,advance,delays}=client([new Response(null,{status:429,headers:{'Retry-After':'3'}}),mk(title()),mk(title())]);
  await assert.rejects(api.titleByMalId(5114),e=>e.status===429&&e.retryAfterMs===3000);
  await assert.rejects(api.titleByMalId(5114),e=>e.status===429);
  assert.equal(requests.length,1);
  advance(3001);
  await Promise.all([api.titleByMalId(5114),api.titleByMalId(5114)]);
  assert.deepEqual(delays,[400]);
});
test('response byte budget rejects oversized and misleading length headers',async()=>{
  const {api}=client([new Response('x',{headers:{'Content-Length':'999999'}}),new Response('x'.repeat(262145))]);
  await assert.rejects(api.titleByMalId(5114),/safe bound/);
  await assert.rejects(api.titleByMalId(5114),/safe bound/);
});
