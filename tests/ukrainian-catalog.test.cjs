'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {hub,hikka,fetchCatalog}=require('../api/ukrainian-catalog').internals;
const row={mal_id:21,id:4853,slug:'van-pis',title_ukrainian:'Ван Піс',has_ukrainian_dub:true};
const a={mal_id:21,slug:'one-piece-929f5d',title_ua:'Ван Піс'};
test('AniHub and Hikka require the exact MAL ID and safe provider title paths',()=>{
    assert.deepEqual(hub({items:[row],total:1},21),{provider:'AniHub',name:'Ван Піс',dub:true,url:'https://anihub.in.ua/anime/van-pis-4853'});
    assert.equal(hub({items:[row],total:2},21),null);
    assert.equal(hub({items:[{...row,slug:'//evil.tld'}]},21),null);
    assert.equal(hub({items:[row]},22),null);
    assert.deepEqual(hikka(a,21),{provider:'Hikka',name:'Ван Піс',dub:false,url:'https://hikka.io/anime/one-piece-929f5d'});
    assert.equal(hikka({...a,mal_id:22},21),null);
    assert.equal(hikka({...a,slug:'../../evil'},21),null);
});
test('one unavailable catalogue leaves the other available without duplicate requests',async()=>{
    const prev=global.fetch;
    let calls=0;
    global.fetch=async url=>{
        calls++;
        if(url.startsWith('https://api.anihub.in.ua/'))return new Response(null,{status:503});
        assert.equal(url,'https://api.hikka.io/integrations/mal/anime/21');
        return Response.json(a);
    };
    try {
        const [r,s]=await Promise.all([fetchCatalog(21),fetchCatalog(21)]);
        assert.equal(r,s);
        assert.equal(r.partial,true);
        assert.equal(r.items[0].provider,'Hikka');
        assert.equal(calls,2);
    }finally{global.fetch=prev;}
});
