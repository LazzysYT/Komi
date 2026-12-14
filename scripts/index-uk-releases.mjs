// Metadata only. No torrent, video, Storage or player requests.
import {nyaaAssets,readSource,normalName,cardAliases} from './dub-release-search.mjs';
import {ukrainianStudios} from './stream-track-language.mjs';
import {readCatalogMetadata} from './stream-season-match.mjs';
import {readWorkerEnv} from './sync-anime-streams.mjs';
import {createClient} from '@supabase/supabase-js';
import {setTimeout as sleep} from 'node:timers/promises';
import {writeFile} from 'node:fs/promises';

await readWorkerEnv();
const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
const cards=(await readCatalogMetadata(db)).filter(c=>Object.keys(c.seasons??{}).length===1&&c.seasons[1])
  .map(c=>({id:c.anime_id,title:c.title,originalTitle:c.original_title,englishTitle:c.english_title,
    year:+c.release_year,type:c.release_type,episodeCount:+c.seasons[1]}));
const indexed=cards.map(c=>[c,cardAliases(c).map(normalName).filter(n=>n.length>=4)]);
const found=new Map();
const labels=['Ukrainian','UKR','UA','Українська','Українською'];
for(const term of [...labels,...ukrainianStudios.map(([s])=>s)]){
  const url=new URL('https://nyaa.si/?page=rss&c=1_3');
  url.searchParams.set('q',term);
  await sleep(1200);
  try{
    const xml=(await readSource(url,2_000_000)).toString('utf8');
    const text=' '+normalName(xml)+' ';
    for(const [card,names] of indexed){
      if(!names.some(n=>text.includes(' '+n+' '))) continue;
      for(const a of nyaaAssets(xml,card,{kind:'audio',lang:'uk',labels})){
        if(a.kind!=='audio') continue;
        const row={shikimori_id:a.animeId,episode:a.episode,studio:a.studio,release:a.url.pathname.split('/').at(-1).split('.')[0],edition:a.edition};
        found.set(JSON.stringify(row),row);
      }
    }
    console.log(term,found.size);
  }catch{console.warn('Unavailable RSS',term)}
}
const rows=[...found.values()];
await writeFile(process.argv.slice(2).find(a=>!a.startsWith('--'))||'uk-candidates.json',JSON.stringify(rows,null,2));
if(process.argv.includes('--enqueue')){
  const ids=new Set(rows.map(r=>r.shikimori_id));
  const queue=cards.filter(c=>ids.has(c.id)).map(c=>({shikimori_id:c.id,anime_title:c.title.slice(0,240)}));
  for(let n=0;n<queue.length;n+=30){
    const {error}=await db.from('stream_priority_queue').upsert(queue.slice(n,n+30),{onConflict:'shikimori_id',ignoreDuplicates:true});
    if(error) throw Error('Queue insert failed '+error.code);
    await sleep(1000);
  }
}
