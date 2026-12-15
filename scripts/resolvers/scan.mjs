import {setTimeout as sleep} from 'node:timers/promises';
import {readCatalogMetadata} from '../stream-season-match.mjs';
import {indexes} from './catalogs.mjs';
import {matchVost,russian} from './direct.mjs';
import {createHlsResolver,createPartnerReader,validatePartnerHls} from './approved-hls.mjs';
import {feedSettings,readIndex} from '../auto-dub-worker.mjs';

export async function append(db,id,m){
  const [v]=m.voices;
  const {error,data}=m.voices.length===1 ? await db.rpc('append_direct_voice',{
    p_anime_id:id,p_episode:m.episode,p_url:m.master,p_studio:v.studio,p_lang:v.lang
  }):await db.rpc('publish_external_anime_episode',{
    p_anime_id:id,p_episode:m.episode,p_master:m.master,
    p_voices:m.voices.map(t=>({studio_name:t.studio,lang:t.lang,is_default:t.is_default}))
  });
  if(error) throw Error('Direct publication failed '+error.code);
  return !!data;
}
export async function scan({db,providers,apply,due,target,episode,from,limit,popular,all,index,catalog}){

  const jobs=new Map();
  if(due||popular){
    const {data,error}=due?await db.rpc('external_stream_resolution_due',{p_limit:limit}):
      await db.from('stream_priority_queue').select('shikimori_id').order('requests_count',{ascending:false}).limit(limit);
    if(error) throw Error('Queue read failed');
    for(const row of data) jobs.set(Number(row.anime_id??row.shikimori_id),row);
    if(!jobs.size) return console.info('No pending titles');
  }
  const cards=catalog??await readCatalogMetadata(db);
  const selected=cards.filter(c=>jobs.size?jobs.has(c.anime_id):target?c.anime_id===target:c.anime_id>from).slice(0,all?cards.length:limit);
  const {shows,releases,issues,libertyIds,libertyComplete}=index??await indexes();
  const vost=matchVost(cards,shows);
  const liberty=new Map();
  for(const r of releases) liberty.set(r.sid,liberty.has(r.sid)?null:r.id);
  const feeds=new Map();
  for(const feed of feedSettings(process.env.MEDIA_DUB_FEEDS)) {
    if(feed.kind!=='video'||[...feed.origins].some(o=>new URL(o).hostname.endsWith('.supabase.co'))) continue;
    try{
      for(const a of await readIndex(feed)){
        if(!['uk','ru'].includes(a.lang)||!a.studio||!a.url.pathname.endsWith('.m3u8')) continue;
        if(!feeds.has(a.animeId)) feeds.set(a.animeId,[]);
        feeds.get(a.animeId).push({...a,cdn:feed.origins});
      }
    }catch{issues.push('feed')}
  }
  const partner=createHlsResolver({providers}),read=createPartnerReader();
  const stats={checked:0,written:0,verified:0,issues:issues.length,ru:0,uk:0};
  console.info(JSON.stringify({cards:selected.length,shows:shows.length,releases:releases.length,feeds:feeds.size,issues}));
  for(let i=0;i<selected.length;i+=40){
    const batch=selected.slice(i,i+40);
    const ids=batch.map(c=>c.anime_id);
    const existing=new Map();
    for(let start=0;;start+=500){
      const {data,error}=await db.from('anime_episodes').select('anime_id,episode_number,source_type,master_m3u8_url,episode_voices(lang,studio_name)')
        .in('anime_id',ids).order('anime_id').order('episode_number').range(start,start+499);
      if(error) throw Error('Read episodes '+error.code);
      for(const row of data) existing.set(row.anime_id+':'+row.episode_number,row);
      if(data.length<500) break;
    }
    for(const c of batch){
      const id=c.anime_id;
      stats.checked++;
      const count=Number(c.seasons?.[1]);
      const old=n=>existing.get(id+':'+n);
      let complete=false;
      if(count>0&&count<=10000&&Object.keys(c.seasons).length===1){
        const missing=Array.from({length:count},(_,j)=>j+1).filter(n=>(!episode||episode===n)&&old(n)?.source_type!=='self_hosted'&&!old(n)?.episode_voices?.some(v=>v.lang==='ru'));
        const {matches,issues:errors}=await partner({id,episode,year:+c.release_year,names:[c.original_title,c.title,c.english_title]});
        for(const a of feeds.get(id)??[]){
          if(old(a.episode)?.source_type==='self_hosted'||(episode&&episode!==a.episode)) continue;
          try{matches.push({episode:a.episode,...await validatePartnerHls(a.url.href,{cdn:a.cdn,read,origin:'https://komianime.online',singleVoice:a})})}
          catch{errors.push('feed')}
        }
        const ru=await russian(c,liberty.get(id),vost.get(id),missing,
          {libertyAbsent:libertyComplete===true && libertyIds instanceof Set && !libertyIds.has(id)});
        stats.issues+=errors.length+ru.issues.length;
        for(const m of [...matches,...ru.matches]){
          const prev=old(m.episode);
          if(m.episode>count||prev?.source_type==='self_hosted'||(prev&&m.voices.length>1)||
            m.voices.every(t=>prev?.episode_voices?.some(v=>v.lang===t.lang&&v.studio_name===t.studio))) continue;
          stats.verified++;
          if(apply&&await append(db,id,m)){
            stats.written++;
            existing.set(id+':'+m.episode,{source_type:prev?.source_type??'external_hls',master_m3u8_url:prev?.master_m3u8_url||m.master,
              episode_voices:[...prev?.episode_voices??[],...m.voices.map(v=>({lang:v.lang,studio_name:v.studio}))]});
            for(const lang of ['ru','uk']) if(m.voices.some(v=>v.lang===lang)) stats[lang]++;
            console.info('published',id,m.episode,m.provider??'feed');
            await sleep(60);
          }
        }
        complete=errors.length===0&&ru.issues.length===0&&Array.from({length:count},(_,i)=>i+1).every(n=>
          old(n)?.master_m3u8_url?.trim()&&['ru','uk'].every(lang=>old(n)?.episode_voices?.some(v=>v.lang===lang)));
      }
      if(due&&apply&&!issues.length&&complete){
        const {error}=await db.rpc('finish_external_stream_resolution',{p_anime_id:id,p_touched_at:jobs.get(id).touched_at});
        if(error) throw Error('Could not finish queue job');
      }
    }
    console.info(JSON.stringify({...stats,nextId:ids.at(-1)}));
    await sleep(600);
  }
  if(issues.length) process.exitCode=1;
  return stats;
}
