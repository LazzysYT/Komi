import {setTimeout as sleep} from 'node:timers/promises';
import {liberty,eligible} from './catalogs.mjs';
import {russian} from './direct.mjs';
import {append} from './scan.mjs';
import {createHlsResolver,createPartnerReader,validatePartnerHls} from './approved-hls.mjs';
import {feedAssets,feedSettings} from '../auto-dub-worker.mjs';

export const LIGHT_LIMITS=Object.freeze({titles:4,episodesPerTitle:2,requests:24,wallMs:25000,providers:2,feeds:1});
const langs=['ru','uk'];

function requestBudget(request) {
  let used=0;
  const overall=AbortSignal.timeout(LIGHT_LIMITS.wallMs);
  return {
    get used(){return used;},
    get exhausted(){return overall.aborted||used>=LIGHT_LIMITS.requests;},
    request(url,opts={}) {
      if(overall.aborted||used>=LIGHT_LIMITS.requests) throw Error('Light resolver request budget exhausted');
      used++;
      return request(url,{...opts,signal:opts.signal?AbortSignal.any([overall,opts.signal]):overall});
    },
  };
}

function episodesOf(data) {
  if(!Array.isArray(data?.episodes)||data.episodes.some(e=>Number(e?.season)>1)) return [];
  return [...new Set(data.episodes.filter(e=>!e?.supplemental).map(e=>Number(e?.number))
    .filter(n=>Number.isSafeInteger(n)&&n>0&&n<=10000))].sort((a,b)=>b-a);
}

async function loadJobs(db,{target,limit,cursor}) {
  if(target) {
    const {data,error}=await db.from('anime_catalog').select('shikimori_id,data').eq('shikimori_id',target).maybeSingle();
    if(error) throw Error('Read target title failed');
    return data?[{anime_id:data.shikimori_id,data:data.data}]:[];
  }
  // Unlike oldest-first batch work, a fresh release cannot get stuck behind
  // the same incomplete head of the queue every five minutes.
  let due=db.from('external_stream_resolution_jobs').select('anime_id,touched_at')
    .lte('next_attempt_at',new Date().toISOString());
  due=cursor===null?due.order('touched_at',{ascending:false}):due.gt('anime_id',cursor);
  const {data:jobs,error}=await due.order('anime_id').limit(limit);
  if(error) throw Error('Queue read failed');
  const ids=(jobs??[]).slice(0,limit).map(job=>job.anime_id);
  if(!ids.length) return [];
  const {data:titles,error:titleError}=await db.from('anime_catalog').select('shikimori_id,data').in('shikimori_id',ids);
  if(titleError) throw Error('Read queued titles failed');
  const byId=new Map((titles??[]).map(title=>[Number(title.shikimori_id),title.data]));
  return jobs.slice(0,limit).map(job=>({...job,data:byId.get(Number(job.anime_id))}));
}

export async function lightScan({db,providers=[],feeds=null,apply=false,target,episode,cursor=null,limit=LIGHT_LIMITS.titles,
    request=fetch,wait=sleep,log=console.info}) {
  if(!Number.isInteger(limit)||limit<1||limit>LIGHT_LIMITS.titles) throw Error('Light batch accepts 1–4 titles');
  const candidates=(await loadJobs(db,{target,limit,cursor})).slice(0,limit)
    .map(job=>({...job,all:episodesOf(job.data)}));
  const budget=requestBudget(request);
  const stats={checked:0,verified:0,written:0,deferred:0,completed:0,ru:0,uk:0,requests:0,
    aniLiberty:'not_needed',notInRecentSample:0,blockedOrAmbiguous:0,ambiguousSeasonLinks:0,issues:0,
    ...(cursor===null?{}:{nextId:candidates.at(-1)?.anime_id??null})};
  let active=candidates.filter(job=>Number.isSafeInteger(Number(job.anime_id)) && Number(job.anime_id)>0 &&
    typeof job.data?.title==='string' && job.data.title.trim() && job.all.length && (!episode||job.all.includes(episode)));
  if(active.length){
    const {data:links,error}=await db.from('stream_season_links').select('anime_id,season_number,stream_anime_id')
      .in('anime_id',active.map(job=>Number(job.anime_id)));
    if(error||!Array.isArray(links)) throw Error('Read stream season mappings failed');
    const ambiguous=new Set(links.filter(link=>Number(link.season_number)!==1||
      Number(link.stream_anime_id)!==Number(link.anime_id)).map(link=>Number(link.anime_id)));
    stats.ambiguousSeasonLinks=ambiguous.size;
    active=active.filter(job=>!ambiguous.has(Number(job.anime_id)));
  }
  stats.deferred=candidates.length-active.length;
  if(!active.length){ log(JSON.stringify(stats));return stats; }

  const ids=active.map(job=>Number(job.anime_id));
  const numbers=[...new Set(active.flatMap(job=>episode?[episode]:job.all.slice(0,LIGHT_LIMITS.episodesPerTitle)))];
  const {data:rows,error}=await db.from('anime_episodes')
    .select('anime_id,episode_number,source_type,master_m3u8_url,episode_voices(lang,studio_name)')
    .in('anime_id',ids).in('episode_number',numbers);
  if(error) throw Error('Read current episode coverage failed');
  const byKey=new Map((rows??[]).map(row=>[row.anime_id+':'+row.episode_number,row]));
  const covered=(id,n,lang)=>{
    const current=byKey.get(id+':'+n);
    return !!current?.master_m3u8_url?.trim()&&!!current.episode_voices?.some(v=>v.lang===lang);
  };
  const needs=(id,n,lang)=>byKey.get(id+':'+n)?.source_type!=='self_hosted'&&!covered(id,n,lang);
  const read=createPartnerReader({request:budget.request,interval:600,wait});
  const sampled=new Map();
  if(active.some(job=>numbers.some(n=>job.all.includes(n)&&needs(job.anime_id,n,'ru')))){
    try{
      const list=JSON.parse(await read(new URL('anime/releases/latest?limit=25&include=id,shikimori,is_blocked_by_geo,is_blocked_by_copyrights',liberty),
        {maxBytes:1_000_000}));
      if(!Array.isArray(list)) throw Error('Unexpected latest response');
      for(const r of list.slice(0,25)){
        const id=Number(r?.shikimori?.id);
        if(!ids.includes(id)) continue;
        sampled.set(id,sampled.has(id)||!eligible(r)||!Number.isSafeInteger(Number(r.id))||Number(r.id)<1?null:r.id);
      }
      stats.aniLiberty='recent_sample';
    }catch {stats.aniLiberty='unavailable';stats.issues++;}
  }
  const approved=createHlsResolver({providers:providers.slice(0,LIGHT_LIMITS.providers),read});
  const feedAssetsByKey=new Map();
  if(active.some(job=>numbers.some(n=>job.all.includes(n)&&needs(job.anime_id,n,'uk')))){
    for(const feed of (feeds??feedSettings(process.env.MEDIA_DUB_FEEDS)).filter(f=>f.kind==='video'&&
        ![...f.origins].some(o=>new URL(o).hostname.endsWith('.supabase.co'))).slice(0,LIGHT_LIMITS.feeds)) {
      try{
        for(const f of feedAssets(await read(feed.url,{maxBytes:2_000_000}),feed)){
          const key=f.animeId+':'+f.episode;
          if(!ids.includes(f.animeId)||!numbers.includes(f.episode)||!langs.includes(f.lang)||!f.studio||
              !f.url.pathname.endsWith('.m3u8')||feedAssetsByKey.has(key)) continue;
          feedAssetsByKey.set(key,{...f,cdn:feed.origins});
        }
      }catch{stats.issues++;}
    }
  }

  for(const job of active){
    const id=Number(job.anime_id);
    const chosen=episode?[episode]:job.all.slice(0,LIGHT_LIMITS.episodesPerTitle);
    const card={anime_id:id,title:job.data.title,original_title:job.data.originalTitle,english_title:job.data.englishTitle,
      release_year:job.data.year,release_type:job.data.type,seasons:{1:job.all.length}};
    stats.checked++;
    const issuesBefore=stats.issues;
    const matches=[];
    const missingRu=chosen.filter(n=>needs(id,n,'ru'));
    if(missingRu.length&&!budget.exhausted){
      const release=sampled.get(id);
      if(release){
        const ru=await russian(card,release,null,missingRu,{request:budget.request});
        stats.issues+=ru.issues.length;
        matches.push(...ru.matches);
      }else if(stats.aniLiberty==='recent_sample') {
        if(sampled.has(id)) stats.blockedOrAmbiguous++;
        else stats.notInRecentSample++;
      }
      // A miss, restriction, ambiguity or unavailability here is never proof of absence.
    }
    for(const n of chosen){
      if(budget.exhausted||!langs.some(lang=>needs(id,n,lang))) continue;
      if(providers.length){
        const direct=await approved({id,episode:n,year:+card.release_year,names:[card.original_title,card.title,card.english_title]});
        stats.issues+=direct.issues.length;
        matches.push(...direct.matches);
      }
      const f=feedAssetsByKey.get(id+':'+n);
      if(!f||!needs(id,n,f.lang)||budget.exhausted) continue;
      try{ matches.push({episode:n,...await validatePartnerHls(f.url.href,{cdn:f.cdn,read,
        origin:'https://komianime.online',singleVoice:f})}); }catch{stats.issues++;}
    }
    const planned=new Set();
    for(const m of matches){
      if(!chosen.includes(m.episode)) continue;
      const key=id+':'+m.episode, old=byKey.get(key);
      if(old?.source_type==='self_hosted'||(old&&m.voices.length>1)||
          !m.voices.some(v=>needs(id,m.episode,v.lang)&&!planned.has(key+':'+v.lang))) continue;
      for(const v of m.voices){planned.add(key+':'+v.lang);}
      stats.verified++;
      if(!apply) continue;
      if(!await append(db,id,m)) continue;
      const voices=[...old?.episode_voices??[],...m.voices.map(v=>({lang:v.lang,studio_name:v.studio}))];
      byKey.set(key,{source_type:old?.source_type??'external_hls',master_m3u8_url:old?.master_m3u8_url||m.master,episode_voices:voices});
      stats.written++;
      for(const lang of langs) if(m.voices.some(v=>v.lang===lang)) stats[lang]++;
      await wait(60);
    }
    // Keep the existing queue entry due on incomplete/sampled lookup. Do not
    // park long-running series or missing sources based on two inspected episodes.
    const complete=chosen.length===job.all.length && !budget.exhausted && stats.aniLiberty!=='unavailable' && stats.issues===issuesBefore &&
        job.all.every(n=>langs.every(lang=>covered(id,n,lang)));
    if(apply&&!target&&complete&&Number.isFinite(Date.parse(job.touched_at))){
      const {error}=await db.rpc('finish_external_stream_resolution',{p_anime_id:id,p_touched_at:job.touched_at});
      if(error) throw Error('Could not finish queue job');
      stats.completed++;
    }else stats.deferred++;
    await wait(600);
  }
  stats.requests=budget.used;
  log(JSON.stringify(stats));
  return stats;
}
