'use strict';
const {readBoundedJson,discardBody}=require('./_bounded-json');
const HEADERS={Accept:'application/json','User-Agent':'KomiAnime/1.0 (+https://komianime.online)'};
const cache=new Map();
function slug(value) {
    return typeof value==='string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length<=180 ? value : '';
}
function title(value) {return typeof value==='string' ? value.trim().slice(0,180) : '';}
function hub(data,id) {
    if(!Array.isArray(data?.items))throw Error('AniHub returned invalid catalogue data');
    const matches=data.items.filter(row=>row?.mal_id===id);
    if(matches.length!==1 || (Number.isInteger(data.total) && data.total>1))return null;
    const x=matches[0],name=title(x.title_ukrainian),key=slug(x.slug);
    if(!name||!key||!Number.isSafeInteger(x.id)||x.id<=0)return null;
    return {provider:'AniHub',name,url:'https://anihub.in.ua/anime/'+key+'-'+x.id,dub:x.has_ukrainian_dub===true};
}
function hikka(data,id) {
    const name=title(data?.title_ua),key=slug(data?.slug);
    if(data?.mal_id!==id||!name||!key)return null;
    return {provider:'Hikka',name,url:'https://hikka.io/anime/'+key,dub:false};
}
async function get(url,id,parse) {
    const r=await fetch(url,{headers:HEADERS,redirect:'error',signal:AbortSignal.timeout(4000)});
    if(r.status===404){await discardBody(r);return null;}
    if(!r.ok){await discardBody(r);throw Error('Catalogue unavailable');}
    return parse(await readBoundedJson(r,256*1024),id);
}
function fetchCatalog(id) {
    const time=Date.now(),hit=cache.get(id);
    if(hit?.until>time)return hit.promise;
    if(cache.size>=40)cache.delete(cache.keys().next().value);
    const record={until:time+30000,promise:null};
    record.promise=Promise.allSettled([
        get('https://api.anihub.in.ua/anime?mal_id='+id+'&page_size=2&show_nsfw=false',id,hub),
        get('https://api.hikka.io/integrations/mal/anime/'+id,id,hikka)
    ]).then(results=>{
        const partial=results.some(r=>r.status==='rejected');
        if(!partial)record.until=Date.now()+300000;
        return {partial,items:results.flatMap(r=>r.status==='fulfilled'&&r.value?[r.value]:[])};
    });
    cache.set(id,record);
    return record.promise;
}
async function handler(req,res) {
    function send(status,body,ttl=0){
        res.statusCode=status;
        res.setHeader('Content-Type','application/json; charset=utf-8');
        res.setHeader('Cache-Control',ttl?'public, max-age='+Math.min(ttl,60)+', s-maxage='+ttl:'no-store');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.end(JSON.stringify(body));
    }
    if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,{error:'method_not_allowed'});}
    const id=req.query?.id;
    if(typeof id!=='string'||!/^[1-9][0-9]{0,8}$/.test(id)||Number(id)>100000000)return send(400,{error:'invalid_id'});
    const result=await fetchCatalog(Number(id));
    return send(200,result,result.partial?25:300);
}
module.exports=handler;
module.exports.internals={hub,hikka,fetchCatalog};
