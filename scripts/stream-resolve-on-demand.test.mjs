import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const core = fs.readFileSync(new URL('../player-core.js',import.meta.url),'utf8');
const loader = fs.readFileSync(new URL('../komi-stream-player.js',import.meta.url),'utf8');
function fixture({guest=false, invoke, language, rows=[]}={}) {
    const localStorage = {getItem:() => language ? JSON.stringify({lang:language}) : null};
    const window = {localStorage};
    const context = vm.createContext({window,location:{href:'https://komi.test'},URL,AbortController,setTimeout,clearTimeout});
    vm.runInContext(core,context);
    vm.runInContext(loader,context);
    const requests = [], queues = [];
    let reads = 0;
    const client = {
        auth:{getSession:async()=>({data:{session:guest ? null : {user:{id:'viewer'}}}})},
        rpc:async(name,args)=>queues.push([name,args.p_shikimori_id]),
        functions:{invoke:async route=>{ requests.push(route); return invoke ? invoke() : {data:{published:true}}; }},
        from(table) {
            const filters = {};
            const builder = {
                select:()=>builder, or:()=>builder, not:()=>builder, order:()=>builder,
                eq:(key,val)=>{filters[key]=val;return builder;},
                maybeSingle:async()=>{ reads++; return {data:rows.find(row=>Object.entries(filters)
                    .every(([key,val])=>row[key]===val))}; },
                abortSignal:()=>builder, range:async()=>{ reads++; return {data:rows}; },
                then(resolve){ resolve({data:table==='stream_season_links' ? [] : rows}); },
            };
            return builder;
        },
    };
    return {requests,queues,client,streams:window.KomiStreams,get reads(){return reads}};
}

const series = {id:1234, shikimoriId:1234, title:'Title', episodes:[{number:1,season:1},{number:2,season:1}]};
function row(number, langs=['ru'], extra={}) {
    return {id:'row-'+number,anime_id:1234,shikimori_id:1234,episode_number:number,source_type:'external_hls',
        master_m3u8_url:'https://media.test/stream-'+number+'.m3u8',episode_voices:langs.map(lang=>({lang})),...extra};
}
const first = series.episodes[0], second = series.episodes[1];

test('another indexed episode does not prevent resolving and refreshing the exact selected episode',async()=>{
    const rows = [row(1)];
    const f = fixture({rows,invoke:async()=>{
        rows.unshift(row(2,[],{id:'other-title',anime_id:777,shikimori_id:1234}),row(2));
        return {data:{published:true}};
    }});
    await f.streams.read(f.client,series);
    const result = await f.streams.warmExactEpisode(f.client,series,second,1,null,'');
    assert.equal(result.id,'row-2');
    assert.equal(result.episode_number,2);
    assert.deepEqual(f.requests,['resolve-episode?id=1234&episode=2']);
    assert.deepEqual(f.queues,[['request_anime_stream',1234]]);
    assert.equal(f.reads,2,'refreshes after publish rather than serving cached pre-resolution rows');
});

test('saved Ukrainian intent requests a missing track on the same canonical episode',async()=>{
    const rows = [row(1)];
    const f = fixture({rows,language:'uk',invoke:async()=>{
        rows[0] = row(1,['ru','uk']);
        return {data:{published:true}};
    }});
    const result = await f.streams.warmExactEpisode(f.client,series,first,1,row(1),'RUS');
    assert.equal(result.id,'row-1');
    assert.equal(result.episode_voices.some(voice=>voice.lang==='uk'),true);
    assert.deepEqual(f.requests,['resolve-episode?id=1234&episode=1']);
});

test('no writes for guests, supplemental or ambiguous season episodes, matching voice or immutable self-hosted streams',async()=>{
    const guest = fixture({guest:true});
    assert.equal(await guest.streams.warmExactEpisode(guest.client,series,second,1,null,''),null);
    assert.deepEqual(guest.requests,[]);
    assert.deepEqual(guest.queues,[]);
    const f = fixture();
    for (const args of [
        [series,{...second,supplemental:true},1,null,'UKR'],
        [series,{number:4,season:1},1,null,'UKR'],
        [series,second,2,null,'UKR'],
        [{...series,episodes:[...series.episodes,{number:3,season:2}]},second,1,null,'UKR'],
        [series,first,1,row(1),'RUS'],
        [series,first,1,row(1,[],{source_type:'self_hosted'}),'UKR'],
    ]) {
        assert.equal(await f.streams.warmExactEpisode(f.client,...args),null);
    }
    assert.deepEqual(f.requests,[]);
    assert.equal(await f.streams.warmExactEpisode(f.client,series,second,1,null,'',{viewer:'another account'}),null);
    assert.deepEqual(f.queues,[]);
    assert.equal(f.reads,0);
});

test('guest playback can still register existing background priority once per title without invoking Edge',async()=>{
    const f = fixture({guest:true});
    await Promise.all([f.streams.requestQueue(f.client,series),f.streams.requestQueue(f.client,series)]);
    assert.deepEqual(f.queues,[['request_anime_stream',1234]]);
    assert.deepEqual(f.requests,[]);
});

test('fallback does not wait for a slow provider; same-episode callers coalesce and other episodes stay throttled',async()=>{
    let finish;
    const f = fixture({invoke:()=>new Promise(resolve=>{finish=resolve;})});
    const firstRequest = f.streams.warmExactEpisode(f.client,series,first,1,null,'',{timeoutMs:20});
    const repeated = f.streams.warmExactEpisode(f.client,series,first,1,null,'',{timeoutMs:20});
    const other = f.streams.warmExactEpisode(f.client,series,second,1,null,'',{timeoutMs:20});
    assert.deepEqual(await Promise.all([firstRequest,repeated,other]),[null,null,null]);
    assert.deepEqual(f.requests,['resolve-episode?id=1234&episode=1']);
    assert.equal(f.reads,0);
    finish({data:{published:true}});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.reads,0,'late provider completion does not reread after the fallback has opened');
});
