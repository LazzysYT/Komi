import {createPartnerReader,validatePartnerHls} from './approved-hls.mjs';
import {liberty,vost,eligible} from './catalogs.mjs';
import {setTimeout as sleep} from 'node:timers/promises';

const origin='https://komianime.online';
const key=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const type=s=>({'тв':'tv','сериал':'tv','полнометражный фильм':'movie','фильм':'movie','тв-спэшл':'tv_special'}[s?.toLowerCase()]||s?.toLowerCase());
const aliases=(names,year,kind)=>names.map(key).filter(Boolean).map(n=>year+'|'+type(kind)+'|'+n);
export function matchVost(cards,shows){
  const reverse=new Map(), matches=new Map();
  for(const c of cards){
    for(const name of aliases([c.title,c.original_title,c.english_title],c.release_year,c.release_type)){
      if(!reverse.has(name)) reverse.set(name,new Set());
      reverse.get(name).add(c.anime_id);
    }
  }
  for(const show of shows){
    const names=String(show.title).split('[')[0].split(/\s+\/\s+/);
    const ids=new Set(aliases(names,show.year,show.type).flatMap(n=>[...reverse.get(n)??[]]));
    if(ids.size!==1) continue;
    const [id]=ids;
    matches.set(id,matches.has(id)?null:show.id);
  }
  return matches;
}
const read=createPartnerReader({interval:350});
const media=createPartnerReader({interval:0});
const cdn=new Set(['https://cache.libria.fun']);
const permitted=url=>url.protocol==='https:' && !url.port && !url.username && !url.password && !url.hash &&
  /^cache\d*\.libria\.fun$/.test(url.hostname);
async function checkLiberty(value,readMedia=media,request=fetch){
  const url=new URL(value);
  if(!cdn.has(url.origin)||!permitted(url)||!/^\/videos\/media\/ts\/[\w/.-]+\.m3u8$/.test(url.pathname)||
     [...url.searchParams].some(([k,v])=>!['countryIso','isAuthorized','isWithVideoAds','isWithVideoAdsAlways'].includes(k)||!/^[a-z0-9]*$/i.test(v))) throw Error('Unexpected playlist');
  // Keep the provider's exact playback flags. Only segment HEADs can redirect.
  const reader=async (u,options)=>{
    if(options.method!=='HEAD') {
      if(u.href!==url.origin+url.pathname) throw Error('Unexpected variant');
      return readMedia(url,options);
    }
    let current=u;
    for(let i=0;i<3&&permitted(current);i++){
      const r=await request(current,{method:'HEAD',redirect:'manual',headers:{Origin:origin},signal:AbortSignal.timeout(7000)});
      if(!['*',origin].includes(r.headers.get('access-control-allow-origin'))) break;
      if(r.ok) return r.headers;
      if(![301,302,307,308].includes(r.status)) break;
      current=new URL(r.headers.get('location'));
    }
    throw Error('Unavailable segment');
  };
  await validatePartnerHls(url.origin+url.pathname,{cdn,read:reader,origin,singleVoice:{lang:'ru',studio:'AniLibria'}});
  return url.href;
}
export async function checkVost(value,head=media){
  if(!/^https?:\/\/video\.animetop\.info\/\d+\/\d+\.mp4$/.test(value)) throw Error('Unexpected MP4');
  const u=new URL(value);
  u.protocol='https:';
  const h=await head(u,{method:'HEAD',origin});
  if(!/^video\/mp4\b/.test(h.get('content-type'))||!(Number(h.get('content-length'))>0)||h.get('accept-ranges')!=='bytes') throw Error('Unavailable MP4');
  return u.href;
}
export async function russian(card,release,show,missing,{libertyAbsent=false,request=fetch}={}){
  const apiRead=request===fetch?read:createPartnerReader({interval:350,request});
  const readMedia=request===fetch?media:createPartnerReader({interval:0,request});
  const matches=[],issues=[];
  const want=new Set(missing);
  async function verify(list,studio,check){
    for(let i=0;i<list.length;i+=4){
      await Promise.all(list.slice(i,i+4).map(async ([episode,url])=>{
        if(!want.has(episode)) return;
        try{
          const master=await check(url);
          if(want.delete(episode)) matches.push({episode,master,provider:studio,voices:[{studio,lang:'ru',is_default:true}]});
        }catch{issues.push(studio)}
      }));
    }
  }
  if(release&&want.size) try{
    const r=JSON.parse(await apiRead(new URL('anime/releases/'+release,liberty),{maxBytes:4000000}));
    if(eligible(r)&&Number(r.shikimori?.id)===Number(card.anime_id))
      await verify(r.episodes.map(e=>[e.ordinal,e.hls_720||e.hls_480||e.hls_1080]),'AniLibria',url=>checkLiberty(url,readMedia,request));
    else issues.push('release');
  }catch{issues.push('release')}
  if(!release&&libertyAbsent===true&&show&&want.size) try{
    await sleep(250);
    const playlist=createPartnerReader({request:(url,options)=>request(url,{...options,method:'POST',body:new URLSearchParams({id:show})})});
    const rows=JSON.parse(await playlist(new URL('playlist',vost),{maxBytes:2000000}));
    const list=rows.map(r=>[Number(/^(\d+) серия$/iu.exec(r.name)?.[1]),r]);
    if(list.length<=Number(card.seasons[1]) && list.every(([n])=>n>0)&&new Set(list.map(([n])=>n)).size===list.length)
      await verify(list,'AnimeVost',async r=>checkVost(r.hd,readMedia).catch(()=>checkVost(r.std,readMedia)));
  }catch{issues.push('playlist')}
  return {matches,issues};
}
