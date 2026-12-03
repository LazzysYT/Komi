'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/mikai');
const {normalize,configuration} = handler.internals;
const payload = (id, overrides = {}) => ({ok:true,result:{
    anime:{ids:{mal:id,mikai:2662,slug:'van-pis-velykyi-kush'}},licensed:false,
    releases:[
        {id:'t_12:voice',kind:'voice',teams:[{name:'Команда А'}],episodesCount:2,episodes:[{number:1,sources:[
            {provider:'moon',embedUrl:'https://moonanime.art/fixture/1'},
            {provider:'moon',embedUrl:'https://moonanime.art/fixture/duplicate'},
            {provider:'moon',embedUrl:'https://moonanime.art.example/fixture/1'},
            {provider:'fenix',embedUrl:'https://fenixplay.xyz/fixture/1'}
        ]},{number:1.5,sources:[{provider:'moon',embedUrl:'https://moonanime.art/fixture/part-2'}]},
        {number:2,sources:[{provider:'moon',embedUrl:'https://moonanime.art/fixture/2.mp4'}]}]},
        {id:'t_15:sub',kind:'sub',teams:[{name:'Команда Б'}],episodesCount:1,episodes:[]}
    ],...overrides
}});
function invoke(query,method='GET') {
    const out={headers:{},setHeader(k,v){this.headers[k]=v;},end(payload){this.body=JSON.parse(payload);}};
    return handler({query,method},out).then(()=>out);
}
test('keyless data credits the teams, separates voices and subtitles and ignores unapproved media',()=>{
    const data = normalize(payload(21),21,configuration({}));
    assert.deepEqual(data.releases.map(r=>[r.kind,r.team,r.count,Object.keys(r.episodes)]),[
        ['voice','Команда А',2,[]],['sub','Команда Б',1,[]]
    ]);
    assert.equal(data.url,'https://mikai.me/anime/2662-van-pis-velykyi-kush');
});
test('only a configured provider with exact HTTPS hostname exposes its own iframe',()=>{
    const data = normalize(payload(21),21,configuration({KOMI_MIKAI_APPROVED_EMBEDS:'moon,unknown'}));
    assert.deepEqual({...data.releases[0].episodes},{1:[{provider:'MoonAnime',url:'https://moonanime.art/fixture/1'}],1.5:[{provider:'MoonAnime',url:'https://moonanime.art/fixture/part-2'}]});
});
test('licensed title cannot expose embeds, and a wrong external ID cannot associate with an episode',()=>{
    const data=normalize(payload(21,{licensed:true,license:{licensedBy:'Netflix'}}),21,new Set(['moon']));
    assert.deepEqual(data.releases,[]);
    assert.equal(data.licensor,'Netflix');
    assert.equal(normalize(payload(21,{license:{licensedBy:'Netflix'}}),21,new Set()).licensor,'Netflix');
    assert.throws(()=>normalize(payload(21),22,new Set()));
    assert.equal(normalize(payload(21,{anime:{ids:{mal:21,mikai:1},isAdult:true}}),21,new Set()),null);
});
test('endpoint rejects malformed requests, reports temporary errors without caching and only returns a requested exact episode',async()=>{
    const previous=global.fetch;
    const oldEnv=process.env.KOMI_MIKAI_APPROVED_EMBEDS;
    let calls=0;
    process.env.KOMI_MIKAI_APPROVED_EMBEDS='moon';
    global.fetch=async (url,options)=>{
        calls++;
        assert.equal(url,'https://api.mikai.me/public/v1/anime/mal:99123/player');
        assert.equal(options.headers.Authorization,undefined);
        assert.equal(options.redirect,'error');
        return calls===1 ? new Response(null,{status:503}) : Response.json(payload(99123));
    };
    try {
        assert.equal((await invoke({id:'1'},'POST')).statusCode,405);
        assert.equal((await invoke({id:'https://evil.invalid'})).statusCode,400);
        assert.equal((await invoke({id:'99123',episode:'1'})).statusCode,400);
        assert.equal((await invoke({id:'99123'})).statusCode,503);
        const meta=await invoke({id:'99123'});
        assert.equal(meta.statusCode,200);
        assert.deepEqual(meta.body.releases[0].numbers,[1,1.5]);
        assert.doesNotMatch(JSON.stringify(meta.body),/moonanime\.art/);
        const exact=await invoke({id:'99123',release:'t_12:voice',episode:'1'});
        assert.equal(exact.headers['Cache-Control'],'no-store');
        assert.equal(exact.body.sources.length,1);
        assert.deepEqual((await invoke({id:'99123',release:'t_12:voice',episode:'2'})).body,{sources:[]});
        assert.equal((await invoke({id:'99123',release:'t_12:voice',episode:'1.5'})).body.sources.length,1);
        assert.equal(calls,2);
    } finally {
        global.fetch=previous;
        if(oldEnv===undefined)delete process.env.KOMI_MIKAI_APPROVED_EMBEDS;
        else process.env.KOMI_MIKAI_APPROVED_EMBEDS=oldEnv;
    }
});

test('watch picker exposes only the exact ASHDI episode on explicit configuration', async()=>{
    const previous=global.fetch;
    const oldEnv=process.env.KOMI_MIKAI_APPROVED_EMBEDS;
    let calls=0;
    global.fetch=async()=>{
        calls++;
        return Response.json(payload(57572,{releases:[
            {id:'team:voice',kind:'voice',teams:[{name:'Anime Classic'}],episodesCount:2,episodes:[
                {number:7,sources:[{provider:'ashdi',embedUrl:'https://ashdi.vip/vod/12345'},
                    {provider:'moon',embedUrl:'https://moonanime.art/iframe/test'}]},
                {number:8,sources:[{provider:'ashdi',embedUrl:'https://ashdi.vip.example/vod/12346'}]}
            ]},
            {id:'team:sub',kind:'sub',teams:[{name:'Anime Classic'}],episodesCount:1,episodes:[
                {number:7,sources:[{provider:'ashdi',embedUrl:'https://ashdi.vip/serial/12345?season=1&episode=7'}]}
            ]},
            {id:'unsafe:sub',kind:'sub',teams:[{name:'Invalid'}],episodesCount:1,episodes:[
                {number:7,sources:[{provider:'ashdi',embedUrl:'https://ashdi.vip/unrelated'}]}
            ]}
        ]}));
    };
    try {
        delete process.env.KOMI_MIKAI_APPROVED_EMBEDS;
        assert.deepEqual((await invoke({id:'57572',watchEpisode:'7'})).body,{tracks:[]});
        assert.equal(calls,0);
        process.env.KOMI_MIKAI_APPROVED_EMBEDS='ashdi,moon';
        assert.equal((await invoke({id:'57572',watchEpisode:'7.5'})).statusCode,400);
        const result=await invoke({id:'57572',watchEpisode:'7'});
        assert.equal(result.headers['Cache-Control'],'no-store');
        assert.deepEqual(result.body.tracks,[
            {kind:'voice',team:'Anime Classic',url:'https://ashdi.vip/vod/12345'},
            {kind:'sub',team:'Anime Classic',url:'https://ashdi.vip/serial/12345?season=1&episode=7'}
        ]);
        assert.deepEqual((await invoke({id:'57572',watchEpisode:'8'})).body.tracks,[]);
        assert.equal(calls,1);
    } finally {
        global.fetch=previous;
        if(oldEnv===undefined)delete process.env.KOMI_MIKAI_APPROVED_EMBEDS;
        else process.env.KOMI_MIKAI_APPROVED_EMBEDS=oldEnv;
    }
});

test('ASHDI browser lookup is allowed only for approved upstream failures, not blocked requests',async()=>{
    const previous=global.fetch,old=process.env.KOMI_MIKAI_APPROVED_EMBEDS;
    process.env.KOMI_MIKAI_APPROVED_EMBEDS='ashdi';
    try{
        for(const [id,status,fallback] of [['57101',502,true],['57102',403,false],['57103',429,false]]){
            global.fetch=async()=>new Response(null,{status});
            const r=await invoke({id,watchEpisode:'9'});
            assert.equal(r.statusCode,503);
            assert.equal(r.body.allowPublicLookup===true,fallback);
        }
    }finally{
        global.fetch=previous;
        if(old===undefined)delete process.env.KOMI_MIKAI_APPROVED_EMBEDS;
        else process.env.KOMI_MIKAI_APPROVED_EMBEDS=old;
    }
});

test('Public browser mode is deliberate and still requires enabling the ASHDI provider',async()=>{
    const old=process.env.KOMI_MIKAI_ASHDI_CLIENT_LOOKUP, oldProviders=process.env.KOMI_MIKAI_APPROVED_EMBEDS;
    const previous=global.fetch;
    process.env.KOMI_MIKAI_ASHDI_CLIENT_LOOKUP='true';
    global.fetch=async()=>{assert.fail('ASHDI browser mode made an upstream server request');};
    try {
        delete process.env.KOMI_MIKAI_APPROVED_EMBEDS;
        assert.deepEqual((await invoke({id:'40930',watchEpisode:'9'})).body,{tracks:[]});
        process.env.KOMI_MIKAI_APPROVED_EMBEDS='ashdi';
        assert.deepEqual((await invoke({id:'40930',watchEpisode:'9'})).body,{publicLookup:true});
        assert.deepEqual((await invoke({id:'40930',watchEpisode:'0'})).body,{error:'invalid_parameters'});
    } finally {
        global.fetch=previous;
        if(old===undefined)delete process.env.KOMI_MIKAI_ASHDI_CLIENT_LOOKUP;
        else process.env.KOMI_MIKAI_ASHDI_CLIENT_LOOKUP=old;
        if(oldProviders===undefined)delete process.env.KOMI_MIKAI_APPROVED_EMBEDS;
        else process.env.KOMI_MIKAI_APPROVED_EMBEDS=oldProviders;
    }
});
