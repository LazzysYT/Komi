'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const handler=require('../api/anime');

function mockRes(){
  return {statusCode:200,headers:{},body:undefined,
    setHeader(name,value){this.headers[name.toLowerCase()]=value;},
    end(body){this.body=body;}
  };
}
const anime={
  title:'Провожающая в последний путь Фрирен',
  description:'История путешествия, волшебства и дружбы.',
  poster:'https://shikimori.io/uploads/poster/animes/52991/dc841cc9fce2aa1e9907a4b61c5d1d92.jpeg',
  year:2023,genres:['Драма','Фэнтези'],type:'Сериал',episodeCount:28
};
test('anime SSR returns unique canonical and social card without client-side routing',async()=>{
  const prev=global.fetch;
  let calls=0;
  global.fetch=async(url,opts)=>{
    calls++;
    assert.ok(opts.headers.apikey,'SSR should use its public catalog read API');
    assert.equal(new URL(url).searchParams.get('shikimori_id'),'eq.52991');
    return {ok:true,json:async()=>[{shikimori_id:52991,data:anime}]};
  };
  try{
    const res=mockRes();
    await handler({method:'GET',query:{id:'52991'}},res);
    assert.equal(calls,1);
    assert.equal(res.statusCode,200);
    assert.match(res.headers['content-type'],/text\/html/);
    const html=res.body;
    assert.match(html,/<link rel="canonical" href="https:\/\/komianime\.online\/anime\/52991">/);
    assert.doesNotMatch(html,/<link rel="canonical" href="https:\/\/komianime\.online\/"/);
    assert.match(html,/<meta property="og:title" content="Провожающая в последний путь Фрирен/);
    assert.match(html,/<meta property="og:site_name" content="KomiAnime">/);
    assert.match(html,/<meta property="og:description" content="История путешествия/);
    assert.match(html,/<meta property="og:url" content="https:\/\/komianime\.online\/anime\/52991">/);
    assert.match(html,/<meta property="og:image" content="https:\/\/komianime\.online\/api\/poster\?src=/);
    assert.match(html,/<meta property="og:image:alt" content="Постер аниме «Провожающая/);
    assert.match(html,/<meta name="twitter:card" content="summary_large_image">/);
    assert.match(html,/<meta name="twitter:title" content="Провожающая/);
    assert.match(html,/<meta name="twitter:image" content="https:\/\/komianime\.online\/api\/poster\?src=/);
    assert.match(html,/<script type="application\/ld\+json">/);
    assert.match(html,/<h1>Провожающая в последний путь Фрирен<\/h1>/);
    assert.match(html,/id="komiTitleVoices" hidden/);
    assert.ok(!html.includes('PERMISSION_DENIED'));
    const head=mockRes();
    await handler({method:'HEAD',query:{id:'52991'}},head);
    assert.equal(head.statusCode,200);
    assert.equal(head.body,'');
    assert.equal(calls,2);
  }finally{global.fetch=prev;}
});
test('title probes read only an ID, and only watch entries need the update time',async t=>{
  const calls=[];
  const episodes=[{season:2,number:3,sources:{Original:'https://fixture.invalid/3.m3u8'}}];
  const row={shikimori_id:52991,data:{...anime,episodes},updated_at:'2026-12-01T00:00:00Z'};
  t.mock.method(global,'fetch',async url=>{
    const q=new URL(url).searchParams;
    calls.push(Object.fromEntries(q));
    const selected=Object.fromEntries(q.get('select').split(',').map(k=>[k,row[k]]));
    return Response.json(q.get('shikimori_id')==='eq.52991'?[selected]:[]);
  });
  const request=async(method,query={})=>{
    const res=mockRes();
    await handler({method,query:{id:'52991',...query}},res);
    return res;
  };
  const head=await request('HEAD');
  assert.equal(head.statusCode,200);
  assert.equal(head.body,'');
  assert.deepEqual(calls[0],{select:'shikimori_id',data:'cs.{}',shikimori_id:'eq.52991',limit:'1'});
  assert.equal((await request('HEAD',{id:'999999'})).statusCode,404);
  const page=await request('GET');
  assert.equal(calls[2].select,'data');
  assert.match(page.body,/season=2&amp;episode=3#player/);
  assert.deepEqual(head.headers,page.headers);
  const watch=await request('GET',{autoplay:'1',season:'2',episode:'3'});
  assert.equal(calls[3].select,'data,updated_at');
  const seed=JSON.parse(watch.body.match(/id="komiWatchEntryData">([^<]+)/)[1]);
  assert.deepEqual(seed,{id:'52991',data:row.data,updatedAt:row.updated_at});
  const watchHead=await request('HEAD',{autoplay:'1'});
  assert.deepEqual(watchHead.headers,watch.headers);
  assert.equal(watchHead.body,'');
  assert.equal(calls[4].select,'shikimori_id');
  assert.equal((await request('HEAD',{voices:'1'})).body,'');
  assert.equal(calls.length,5);
});

test('failed probes do not retry or fetch the whole catalog',async t=>{
  const upstream=t.mock.method(global,'fetch',async()=>new Response('quota',{status:402}));
  t.mock.method(console,'error',()=>{});
  const res=mockRes();
  await handler({method:'HEAD',query:{id:'52991'}},res);
  assert.equal(res.statusCode,503);
  assert.equal(res.headers['cache-control'],'no-store');
  assert.equal(upstream.mock.callCount(),1);
  assert.equal(new URL(upstream.mock.calls[0].arguments[0]).pathname,'/rest/v1/anime_catalog');
});

test('title voice badges read the exact upstream title through its public endpoint',async()=>{
  const prev=global.fetch;
  global.fetch=async(url,opts)=>{
    const request = new URL(url);
    assert.equal(request.pathname,'/rest/v1/rpc/stream_title_voices');
    assert.equal(request.searchParams.get('p_anime_id'),'52991');
    assert.ok(opts.headers.apikey);
    return {ok:true,json:async()=>[{studio_name:'AniLibria'},{studio_name:'Студия <Тест>'}]};
  };
  try {
    const res=mockRes();
    await handler({method:'GET',query:{id:'52991',voices:'1'}},res);
    assert.equal(res.statusCode,200);
    assert.deepEqual(JSON.parse(res.body),['AniLibria','Студия <Тест>']);
  } finally {global.fetch=prev;}
});
test('anime SSR rejects malformed IDs without querying the database',async()=>{
  const prev=global.fetch;
  global.fetch=async()=>{throw Error('Unexpected network call')};
  try{
    const res=mockRes();
    await handler({method:'GET',query:{id:'../../private'}},res);
    assert.equal(res.statusCode,404);
    const post=mockRes();
    await handler({method:'POST',query:{id:'52991'}},post);
    assert.equal(post.statusCode,405);
  }finally{global.fetch=prev;}
});

test('public preview explains external playback only when no licensed ad-free source exists',async()=>{
  const prev=global.fetch;
  let data;
  global.fetch=async()=>({ok:true,json:async()=>[{shikimori_id:52991,data}]});
  const embed='https://vendor.example/watch/1?private_test_marker=ABC';
  const direct='https://cdn.example/episode.m3u8';
  const ep=(number,sources)=>({season:1,number,sources});
  const cases=[
    ['external legacy', [{url:'<iframe src="'+embed+'"></iframe>'}], true],
    ['unapproved iframe with ad-free label', [ep(1,{'Без рекламы · Проверочный':embed})], true],
    ['licensed option on another episode', [ep(1,{Kodik:embed}),ep(2,{'Без рекламы · Партнёр':direct})], false],
    ['direct playback without an external option', [ep(1,{Original:direct})], false],
    ['demo and invalid sources', [ep(1,{Demo:'https://storage.googleapis.com/gtv-videos-bucket/sample/demo.mp4',Invalid:'javascript:alert(1)'})], false],
    ['metadata-only title', [], false]
  ];
  try {
    for (const [label,episodes,expected] of cases) {
      data={...anime,episodes};
      const res=mockRes();
      await handler({method:'GET',query:{id:'52991'}},res);
      assert.equal(res.statusCode,200,label);
      assert.equal(res.body.includes('<aside class="watch-source-note"'),expected,label);
      if (expected) {
        assert.match(res.body,/Возможна реклама/);
        assert.match(res.body,/позицию просмотра/);
        assert.match(res.body,/>▷ Смотреть онлайн</);
      }
      assert.doesNotMatch(res.body,/private_test_marker|cdn\.example|<iframe/i);
      assert.match(res.body,/href="\/anime\/52991#player"/);
    }
  } finally { global.fetch=prev; }
});

test('anime preview keeps ONA type and preserves a long synopsis with a short snippet',async()=>{
  const prev=global.fetch;
  const intro = 'Фрирен продолжает исследовать города и знакомится с новыми людьми. ';
  const end = 'Они наконец находят библиотеку.';
  const description = intro.repeat(9) + end;
  global.fetch=async()=>({ok:true,json:async()=>[{shikimori_id:56885,data:{...anime,type:'ona',description}}]});
  try {
    const res=mockRes();
    await handler({method:'GET',query:{id:'56885'}},res);
    assert.match(res.body,/<li>2023<\/li><li>ONA<\/li>/);
    assert.match(res.body,/"@type":"CreativeWork"/);
    assert.ok(res.body.match(/name="description" content="([^"]+)"/)[1].length <= 155);
    assert.match(res.body,/<details class="komi-title-synopsis"><summary><span class="komi-synopsis-expand">Развернуть<\/span>/);
    assert.ok(res.body.includes(description) && res.body.includes(end));
  } finally {global.fetch=prev;}
});
