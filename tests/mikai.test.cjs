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
    const oldUnified=process.env.KOMI_MIKAI_UNIFIED_TRACKS;
    delete process.env.KOMI_MIKAI_UNIFIED_TRACKS;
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
        assert.equal((await invoke({id:'99123',episode:'-1'})).statusCode,400);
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
        assert.deepEqual((await invoke({id:'99124',episode:'1'})).body,{sources:[]});
        assert.equal(calls,2,'no upstream lookup when unified import is disabled');
        process.env.KOMI_MIKAI_UNIFIED_TRACKS='1';
        const aggregate=await invoke({id:'99123',episode:'1'});
        assert.deepEqual(aggregate.body,{sources:[{
            provider:'MoonAnime',url:'https://moonanime.art/fixture/1',team:'Команда А',kind:'voice'
        }]});
        assert.deepEqual((await invoke({id:'99123',episode:'2'})).body,{sources:[]});
        assert.equal(calls,2);
        delete process.env.KOMI_MIKAI_APPROVED_EMBEDS;
        assert.deepEqual((await invoke({id:'99124',episode:'1'})).body,{sources:[]});
        assert.equal(calls,2,'no upstream lookup when no iframe was approved');
    } finally {
        global.fetch=previous;
        if(oldUnified===undefined)delete process.env.KOMI_MIKAI_UNIFIED_TRACKS;
        else process.env.KOMI_MIKAI_UNIFIED_TRACKS=oldUnified;
        if(oldEnv===undefined)delete process.env.KOMI_MIKAI_APPROVED_EMBEDS;
        else process.env.KOMI_MIKAI_APPROVED_EMBEDS=oldEnv;
    }
});
