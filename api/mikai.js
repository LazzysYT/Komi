'use strict';
const {readBoundedJson, discardBody} = require('./_bounded-json');

const BASE = 'https://api.mikai.me/public/v1/anime/';
const KNOWN = new Map([['moon','moonanime.art'],['fenix','fenixplay.xyz'],['ashdi','ashdi.vip'],['tortuga','tortuga.tw']]);
const PROVIDER_LABELS = new Map([['moon','MoonAnime'],['fenix','Fenix'],['ashdi','Ashdi'],['tortuga','Tortuga']]);
const titles = new Map();
const LIMIT = 32;
const validId = value => typeof value === 'number' ? Number.isSafeInteger(value) && value > 0 && value <= 100000000 : false;
const validEpisode = n => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 100000 && /^\d+(?:\.\d{1,6})?$/.test(String(n));
const clean = (value, limit) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu,'').trim().slice(0,limit) : '';
// Enable one explicitly approved provider at a time after verifying guest embeds
// for the production origin. Neither an API listing nor this flag certifies ads.
function configuration(env = process.env) {
    return new Set(String(env.KOMI_MIKAI_APPROVED_EMBEDS || '').split(',').map(x=>x.trim()).filter(x=>KNOWN.has(x)));
}
function embed(source, approved) {
    const host = KNOWN.get(source?.provider);
    if (!host || !approved.has(source.provider) || typeof source.embedUrl !== 'string' || source.embedUrl.length > 1600) return '';
    try {
        const u = new URL(source.embedUrl);
        return u.protocol === 'https:' && u.hostname === host && !u.username && !u.password && !u.port && u.pathname !== '/' && !/\.(?:m3u8|mp4|mpd|webm)$/i.test(u.pathname)
            ? u.href : '';
    } catch { return ''; }
}
function normalize(payload, malId, approved) {
    const result = payload?.result;
    const ids = result?.anime?.ids;
    if (payload?.ok !== true || ids?.mal !== malId || !validId(ids?.mikai) || typeof result.licensed !== 'boolean' ||
        !Array.isArray(result.releases)) throw Error('Invalid Mikai title');
    if (result.anime.isAdult === true) return null;
    const slug = /^[a-z0-9-]{1,180}$/.test(ids.slug || '') ? ids.slug : '';
    const item = {
        url: 'https://mikai.me/anime/'+ids.mikai+(slug ? '-'+slug : ''),
        licensed: result.licensed === true, releases: [],
        licensor: clean(result.license?.licensedBy,80)
    };
    if (item.licensed) return item;
    const seen = new Set();
    for (const r of result.releases.slice(0,80)) {
        if (!['voice','sub'].includes(r?.kind) || !/^[a-z0-9_:-]{1,80}$/i.test(r.id || '') || seen.has(r.id)) continue;
        const title = (Array.isArray(r.teams) ? r.teams : []).slice(0,8).map(t=>clean(t?.name,65)).filter(Boolean).join(' + ');
        if (!title || !validId(r.episodesCount)) continue;
        seen.add(r.id);
        const episodes = Object.create(null);
        if (approved.size && Array.isArray(r.episodes)) for (const ep of r.episodes.slice(0,2000)) {
            if (!validEpisode(ep?.number) || !Array.isArray(ep.sources) || episodes[ep.number]) continue;
            const sr = [];
            const names = new Set();
            for (const entry of ep.sources.slice(0,16)) {
                const url = embed(entry, approved);
                if (url && !names.has(entry.provider)) {
                    names.add(entry.provider);
                    sr.push({provider:PROVIDER_LABELS.get(entry.provider),url});
                }
            }
            if (sr.length) episodes[ep.number] = sr;
        }
        item.releases.push({id:r.id,kind:r.kind,team:title,count:r.episodesCount,episodes});
    }
    return item;
}
async function fetchTitle(id, approved) {
    const url = BASE+'mal:'+id+'/player'+(approved.size ? '' : '?episodes=false');
    const response = await fetch(url, {
        headers:{Accept:'application/json','User-Agent':'KomiAnime/1.0 (+https://komianime.online)'},
        redirect:'error',signal:AbortSignal.timeout(5500)
    });
    if (response.status === 404) { await discardBody(response); return null; }
    if (!response.ok) { await discardBody(response); throw Object.assign(Error('Mikai unavailable'),{status:response.status}); }
    return normalize(await readBoundedJson(response, approved.size ? 4*1024*1024 : 256*1024), id, approved);
}
function getTitle(id, approved) {
    const key = id+':'+[...approved].sort().join(',');
    const now = Date.now();
    const present = titles.get(key);
    if (present?.until>now) return present.promise;
    if (titles.size>=LIMIT) titles.delete(titles.keys().next().value);
    const entry = {until:now+300000,promise:null};
    entry.promise = fetchTitle(id,approved).catch(e=>{
        if(titles.get(key)===entry)titles.delete(key);
        throw e;
    });
    titles.set(key,entry);
    return entry.promise;
}
function reply(res, code, data, cache = 'no-store') {
    res.statusCode=code;
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control',cache);
    res.setHeader('X-Content-Type-Options','nosniff');
    res.end(JSON.stringify(data));
}
async function handler(req,res) {
    if (req.method!=='GET') { res.setHeader('Allow','GET'); return reply(res,405,{error:'method_not_allowed'}); }
    const {id,release,episode,watchEpisode} = req.query || {};
    const single = typeof id === 'string' && /^[1-9][0-9]{0,8}$/.test(id) && validId(Number(id));
    const selected = typeof release === 'string' && /^[a-z0-9_:-]{1,80}$/i.test(release) &&
        typeof episode === 'string' && /^(?:0|[1-9][0-9]{0,5})(?:\.[0-9]{1,6})?$/.test(episode) && validEpisode(Number(episode));
    if (!single || ((release!==undefined || episode!==undefined) && !selected)) return reply(res,400,{error:'invalid_parameters'});
    const approved = configuration();
    const clientLookup = process.env.KOMI_MIKAI_ASHDI_CLIENT_LOOKUP === 'true';
    if (watchEpisode !== undefined) {
        if (release !== undefined || episode !== undefined || typeof watchEpisode !== 'string' ||
            !/^[1-9][0-9]{0,5}$/.test(watchEpisode) || !validEpisode(Number(watchEpisode)))
            return reply(res,400,{error:'invalid_parameters'});
        if (!approved.has('ashdi')) return reply(res,200,{tracks:[]});
        // This mode deliberately uses Mikai's supported public browser API
        // as the primary data path, not as a reaction to a blocked request.
        if (clientLookup) return reply(res,200,{publicLookup:true});
        try {
            const data = await getTitle(Number(id),approved);
            const tracks = (data?.releases || []).flatMap(r => {
                const candidate = r.episodes[Number(watchEpisode)]?.find(s => s.provider === 'Ashdi');
                if (!candidate || !/^\/(?:vod|serial)\/[1-9]\d*\/?$/.test(new URL(candidate.url).pathname)) return [];
                return [{kind:r.kind,team:r.team,url:candidate.url}];
            });
            return reply(res,200,{tracks,url:data?.url || ''});
        } catch (error) {
            const upstream = Number.isInteger(error?.status) ? 'HTTP_'+error.status :
                error?.name === 'TimeoutError' ? 'TIMEOUT' :
                error instanceof TypeError ? 'FETCH_ERROR' : 'INVALID_PAYLOAD';
            console.warn('MIKAI_ASHDI_WATCH', upstream);
            if (process.env.VERCEL_ENV === 'preview') res.setHeader('X-Komi-ASHDI-Status',upstream);
            // The public Mikai API also allows ordinary browser requests. Only
            // signal this fallback after the provider's configuration check.
            return reply(res,503,{error:'mikai_unavailable',
                ...(Number.isInteger(error?.status) && error.status < 500 ? {} : {allowPublicLookup:true})});
        }
    }
    if(clientLookup)approved.delete('ashdi');
    try {
        const data = await getTitle(Number(id),approved);
        if (selected) {
            const found = data?.releases.find(r=>r.id===release);
            return reply(res,200,{sources:found?.episodes[Number(episode)] || []});
        }
        if (!data) return reply(res,200,{found:false},'public, max-age=60, s-maxage=300');
        const releases = data.releases.map(({episodes,...r})=>{
            const numbers=Object.keys(episodes).map(Number).sort((a,b)=>a-b);
            const providers=new Map();
            for(const number of numbers)for(const source of episodes[number]){
                if(!providers.has(source.provider))providers.set(source.provider,[]);
                providers.get(source.provider).push(number);
            }
            return {...r,numbers,players:[...providers].map(([provider,numbers])=>({provider,numbers}))};
        });
        return reply(res,200,{found:true,url:data.url,licensed:data.licensed,licensor:data.licensor,releases},'public, max-age=60, s-maxage=300');
    } catch { return reply(res,503,{error:'mikai_unavailable'}); }
}
module.exports = handler;
module.exports.internals = {normalize,embed,configuration,fetchTitle};
