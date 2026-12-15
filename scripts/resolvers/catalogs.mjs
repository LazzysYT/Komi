import { setTimeout as sleep } from 'node:timers/promises';
import { createPartnerReader } from './approved-hls.mjs';

export const liberty='https://aniliberty.top/api/v1/';
export const vost='https://api.animevost.org/v1/';
export const eligible=r=>r && !r.is_blocked_by_copyrights && !r.is_blocked_by_geo;
export async function indexes({latest=false,read=createPartnerReader({interval:600})}={}){
  const releases=[], shows=[], issues=[], libertyIds=new Set();
  let libertyComplete=false;
  for(const api of [liberty,vost]){
    if(api===vost&&!libertyComplete) continue;
    try{
      const seen=new Set();
      let allCanonical=true,expectedPages;
      for(let page=1;page<=200;page++){
        const path=api===liberty
          ? 'anime/catalog/releases?limit=50&include=id,shikimori,is_blocked_by_geo,is_blocked_by_copyrights,episodes_total&page='+page
          : 'last?quantity=40&page='+page;
        const b=JSON.parse(await read(new URL(path,api),{maxBytes:2_000_000}));
        if(!Array.isArray(b.data)) throw Error('schema');
        let fresh=0;
        for(const r of b.data){
          if(!Number.isSafeInteger(+r.id)||+r.id<=0||seen.has(r.id)){ allCanonical=false; continue; }
          seen.add(r.id);fresh++;
          if(api===liberty){
            const sid=Number(r.shikimori?.id);
            if(Number.isSafeInteger(sid)&&sid>0) {
              libertyIds.add(sid); // A restricted/repeated release still exists at AniLiberty.
              if(eligible(r)) releases.push({id:r.id,sid,count:r.episodes_total});
            } else allCanonical=false;
          } else shows.push({id:r.id,title:r.title,year:r.year,type:r.type});
        }
        const totalPages=Number(b.meta?.pagination?.total_pages);
        if(api===liberty){
          expectedPages??=totalPages;
          if(!Number.isSafeInteger(totalPages)||totalPages<1||totalPages!==expectedPages) allCanonical=false;
        }
        if(api===liberty && !latest && allCanonical && fresh && page===totalPages)
          libertyComplete=true;
        if(latest||!fresh||page>=(b.meta?.pagination?.total_pages??Math.ceil(b.state?.count/40))) break;
        await sleep(100);
      }
    }catch(e){issues.push([api,e.status??e.name])}
  }
  return {releases,shows,issues,libertyIds,libertyComplete};
}
