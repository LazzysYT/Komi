import { createClient } from '@supabase/supabase-js';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { createHlsResolver, readPartnerConfig } from './resolvers/approved-hls.mjs';
import { readWorkerEnv } from './sync-anime-streams.mjs';

function whole(input, label, fallback, max) {
  if (input === undefined) return fallback;
  if (!/^(?:0|[1-9]\d*)$/.test(input) || !Number.isSafeInteger(Number(input)) || Number(input)>max) throw Error('Invalid '+label);
  return Number(input);
}
export function chooseForMissing(matches, occupied = new Set()) {
  const sorted = [...matches].sort((a,b)=>{
    const both = x=>Number(x.voices.some(v=>v.lang==='uk')&&x.voices.some(v=>v.lang==='ru'));
    const ukrainian = x=>Number(x.voices.some(v=>v.lang==='uk'));
    return a.episode-b.episode || both(b)-both(a) || ukrainian(b)-ukrainian(a) || a.provider.localeCompare(b.provider);
  });
  const chosen = [];
  const used = new Set(occupied);
  for (const row of sorted) {
    if (used.has(row.episode)) continue;
    chosen.push(row); used.add(row.episode);
  }
  return chosen;
}
const catalogId = row=>Number(row.shikimori_id);
const toTarget = ({shikimori_id,data}) => ({
  id:Number(shikimori_id),
  year:Number(data?.year ?? data?.airedOn?.year ?? 0) || null,
  names:[...new Set([data?.originalTitle,data?.russianTitle,data?.ukrainianTitle,data?.englishTitle,data?.title].filter(x=>typeof x==='string'&&x.trim()))],
});
const checked = async (req, label)=>{
  const {data,error}=await req;
  if(error) throw Error(label+' ('+(error.code ?? 'database error')+')');
  return data;
};
async function loadTargets(db,{due,from,limit,popular,target}){
  if (due) {
    const rows=await checked(db.rpc('external_stream_resolution_due',{p_limit:limit}), 'Read external release queue');
    return rows.map(x=>({shikimori_id:x.anime_id,data:x.data, touched_at:x.touched_at}));
  }
  if(target){
    const row=await checked(db.from('anime_catalog').select('shikimori_id,data').eq('shikimori_id',target).maybeSingle(), 'Read target title');
    return row?[row]:[];
  }
  if(popular){
    const queue=await checked(db.from('stream_priority_queue').select('shikimori_id').order('requests_count',{ascending:false}).order('shikimori_id').limit(limit), 'Read requested titles');
    const ids=queue.map(x=>x.shikimori_id);
    if(!ids.length) return [];
    const rows=await checked(db.from('anime_catalog').select('shikimori_id,data').in('shikimori_id',ids), 'Read requested title metadata');
    const rank=new Map(ids.map((x,i)=>[Number(x),i]));
    return rows.sort((a,b)=>rank.get(catalogId(a))-rank.get(catalogId(b)));
  }
  return checked(db.from('anime_catalog').select('shikimori_id,data').gt('shikimori_id',from).order('shikimori_id').limit(limit), 'Read catalog page');
}
export async function runResolve({db, resolve, targets, apply=false, due=false, episode=null, maxMs=60_000, now=Date.now}) {
  const stats={checked:0,verified:0,written:0,issues:0,ru:{titles:0,episodes:0},uk:{titles:0,episodes:0},nextId:null};
  const started=now();
  for(const row of targets){
    if(now()-started>=maxMs) break;
    const target=toTarget(row);
    const old=await checked(db.from('anime_episodes').select('episode_number').eq('anime_id',target.id)
      .not('master_m3u8_url','is',null), 'Read existing streams');
    const occupied=new Set(old.map(x=>x.episode_number));
    // Unmapped merged seasons must go through season reconciliation first.
    const eps=Array.isArray(row.data?.episodes)?row.data.episodes:[];
    const multiSeason=eps.some(x=>Number(x?.season)>1);
    if(!multiSeason && (episode==null || !occupied.has(episode))) {
      const out=await resolve({...target,episode});
      const chosen=chooseForMissing(out.matches,occupied);
      stats.verified+=chosen.length;
      stats.issues+=out.issues.length;
      for(const lang of ['uk','ru']) {
        const episodes=chosen.filter(x=>x.voices.some(v=>v.lang===lang)).length;
        stats[lang].episodes+=episodes;
        if(episodes) stats[lang].titles++;
      }
      if(apply) for(const candidate of chosen) {
        const published=await checked(db.rpc('publish_external_anime_episode',{
          p_anime_id:target.id, p_episode:candidate.episode, p_master:candidate.master,
          p_voices:candidate.voices.map(v=>({studio_name:v.studio,lang:v.lang,is_default:v.is_default})),
        }), 'Publish missing external episode');
        if(published) stats.written++;
      }
    }
    if(apply&&due) await checked(db.rpc('finish_external_stream_resolution',{
      p_anime_id:target.id,p_touched_at:row.touched_at,
    }), 'Finish external resolution');
    stats.checked++;
    stats.nextId=target.id;
  }
  return stats;
}

export async function main(args=process.argv.slice(2)) {
  await readWorkerEnv();
  const {values:v}=parseArgs({args,options:{
    apply:{type:'boolean'},due:{type:'boolean'},popular:{type:'boolean'},'from-id':{type:'string'},
    limit:{type:'string'},'shikimori-id':{type:'string'},episode:{type:'string'},
  }});
  const providers=readPartnerConfig(process.env.KOMI_EXTERNAL_HLS_APIS);
  if(!providers.length){
    if(v.apply) throw Error('No approved external HLS APIs configured; no writes made');
    console.info(JSON.stringify({status:'disabled',reason:'no_approved_external_hls_api',checked:0,written:0}));
    return;
  }
  if(v.apply && process.env.KOMI_EXTERNAL_HLS_ENABLE_WRITES!=='1') throw Error('External HLS writes remain disabled');
  const from=whole(v['from-id'],'--from-id',0,Number.MAX_SAFE_INTEGER), target=whole(v['shikimori-id'],'--shikimori-id',null,Number.MAX_SAFE_INTEGER);
  const limit=whole(v.limit,'--limit',v.due?6:30,v.due?12:100), episode=whole(v.episode,'--episode',null,10000);
  if(!limit || target===0 || episode===0 || (episode&&!target) || [v.due,v.popular,target].filter(Boolean).length>1 || (from&&(v.due||v.popular||target)))
    throw Error('Choose one scan mode, and pair --episode with --shikimori-id');
  const url=process.env.SUPABASE_URL;
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key) throw Error('Server-side Supabase URL and service credentials required');
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const targets=await loadTargets(db,{due:v.due,from,limit,popular:v.popular,target});
  const stats=await runResolve({db,resolve:createHlsResolver({providers}),targets,apply:v.apply,due:v.due,episode,maxMs:v.due?35_000:120_000});
  console.info(JSON.stringify({mode:v.apply?'apply':'preview',...stats}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(e=>{console.error(e.message);process.exitCode=1});
