import { setTimeout as sleep } from 'node:timers/promises';
import { createPartnerReader } from './approved-hls.mjs';

export const liberty='https://aniliberty.top/api/v1/';
export const vost='https://api.animevost.org/v1/';
export const eligible=r=>r && !r.is_blocked_by_copyrights && !r.is_blocked_by_geo;
export async function indexes({latest=false,read=createPartnerReader({interval:600})}={}){
  const releases=[], shows=[], issues=[];
  for(const api of [liberty,vost]){
    try{
      const seen=new Set();
      for(let page=1;page<=200;page++){
        const path=api===liberty
          ? 'anime/catalog/releases?limit=50&include=id,shikimori,is_blocked_by_geo,is_blocked_by_copyrights,episodes_total&page='+page
          : 'last?quantity=40&page='+page;
        const b=JSON.parse(await read(new URL(path,api),{maxBytes:2_000_000}));
        if(!Array.isArray(b.data)) throw Error('schema');
        let fresh=0;
        for(const r of b.data){
          if(!Number.isSafeInteger(+r.id)||+r.id<=0||seen.has(r.id)) continue;
          seen.add(r.id);fresh++;
          if(api===liberty){
            if(eligible(r)&&r.shikimori?.id) releases.push({id:r.id,sid:r.shikimori.id,count:r.episodes_total});
          } else shows.push({id:r.id,title:r.title,year:r.year,type:r.type});
        }
        if(latest||!fresh||page>=(b.meta?.pagination?.total_pages??Math.ceil(b.state?.count/40))) break;
        await sleep(100);
      }
    }catch(e){issues.push([api,e.status??e.name])}
  }
  return {releases,shows,issues};
}
