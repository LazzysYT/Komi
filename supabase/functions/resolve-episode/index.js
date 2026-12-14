import {createClient} from 'npm:@supabase/supabase-js@2.105.0';
import {createPartnerReader,createHlsResolver,readPartnerConfig} from '../../../scripts/resolvers/approved-hls.mjs';
import {liberty,vost,eligible} from '../../../scripts/resolvers/catalogs.mjs';
import {matchVost,russian} from '../../../scripts/resolvers/direct.mjs';

const origin='https://komianime.online';
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'apikey,authorization,x-client-info,content-type',
  'Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
const reply=(published=false,status=200)=>Response.json({published},{status,headers});
async function candidates(c){
  const query=(c.original_title||c.title).slice(0,120);
  const api=createPartnerReader({interval:0});
  const search=createPartnerReader({request:(url,opts)=>fetch(url,{...opts,method:'POST',body:new URLSearchParams({name:query,page:1,quantity:20})})});
  const [a,b]=await Promise.all([
    api(new URL('app/search/releases?query='+encodeURIComponent(query),liberty),{maxBytes:1000000}).then(JSON.parse).catch(()=>[]),
    search(new URL('search',vost),{maxBytes:1000000}).then(JSON.parse).catch(()=>({}))
  ]);
  const hits=a.filter(r=>eligible(r)&&r.shikimori?.id===c.anime_id);
  const show=matchVost([c],b.data??[]).get(c.anime_id);
  return [hits.length===1?hits[0].id:null,show];
}

Deno.serve(async req=>{
  if(req.method==='OPTIONS') return new Response(null,{headers});
  if(req.method!=='POST'||req.headers.get('origin')!==origin) return reply(false,403);
  const bearer=req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if(!bearer) return reply(false,401);
  try{
    const id=Number(new URL(req.url).searchParams.get('id'));
    const episode=Number(new URL(req.url).searchParams.get('episode'));
    if(!Number.isSafeInteger(id)||id<1||!Number.isInteger(episode)||episode<1||episode>10000) return reply(false,400);
    const db=createClient(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false}});
    const {data:auth}=await db.auth.getUser(bearer);
    if(!auth.user) return reply(false,401);
    const {data:job,error}=await db.from('external_stream_resolution_jobs')
      .update({next_attempt_at:new Date(Date.now()+300000).toISOString()}).eq('anime_id',id)
      .lte('next_attempt_at',new Date().toISOString()).select('anime_id').maybeSingle();
    if(error) return reply(false,503);
    if(!job) return reply();
    const {data:row}=await db.from('anime_catalog').select('data').eq('shikimori_id',id).single();
    const c=row?.data;
    if(!c?.title||!Array.isArray(c.episodes)||c.episodes.some(e=>Number(e?.season)>1)||
       !c.episodes.some(e=>!e?.supplemental&&Number(e?.number)===episode)) return reply();
    const card={anime_id:id,title:c.title,original_title:c.originalTitle,english_title:c.englishTitle,
      release_type:c.type,release_year:c.year,seasons:{1:c.episodes.length}};
    const partners=createHlsResolver({providers:readPartnerConfig(Deno.env.get('KOMI_EXTERNAL_HLS_APIS'))});
    const [external,ru]=await Promise.all([
      partners({id,episode,year:+c.year,names:[c.title,c.originalTitle]}),
      candidates(card).then(([release,show])=>russian(card,release,show,[episode]))
    ]);
    let published=false;
    for(const m of [...external.matches,...ru.matches]){
      const [v]=m.voices;
      const result=m.voices.length===1 ? await db.rpc('append_direct_voice',{
        p_anime_id:id,p_episode:episode,p_url:m.master,p_studio:v.studio,p_lang:v.lang
      }):await db.rpc('publish_external_anime_episode',{p_anime_id:id,p_episode:episode,p_master:m.master,
        p_voices:m.voices.map(t=>({studio_name:t.studio,lang:t.lang,is_default:t.is_default}))});
      if(result.data) published=true;
    }
    return reply(published);
  }catch{return reply(false,503)}
});
