/* Public KomiAnime catalog cache, IndexedDB only. No auth/session/account
 * records, watch progress, payment details or episode-source URLs are stored.
 * This is a fast first paint for RETURNING visitors, not a replacement for RLS. */
(function (root) {
  'use strict';
  const NAME='komi-public-catalog-v1';
  const RECORD='latest';
  const VERSION=4; // Retain language variants and age ratings for cached search and filters.
  const TTL=12*60*60*1000;
  const MAX_RECORDS=15000;
  const CHUNK_SIZE=256;
  const chunkKey=index=>RECORD+':'+index;
  const STRING_FIELDS=[
    'id','title','originalTitle','english','japanese','russian','englishTitle','japaneseTitle','romaji',
    'titleEnglish','titleJapanese','titleRomaji','titleRussian','titleUkrainian','title_ua','title_uk','titleUa','titleUk','description_ua','description_uk','desc_ua','descriptionUkrainian','poster','banner',
    'type','kind','genre','status','releaseStatus','animeStatus',
    'nextEpisodeAt','lastEpisodeAddedAt',
    'komiCardUpdatedAt','syncStatus','scheduleSource'
  ];
  const NUMBER_FIELDS=['shikimoriId','shikiRating','episodeCount'];
  const COUNT_FIELDS=['mainEpisodeCount','extraEpisodeCount'];
  const RELEASE_NUMBER_FIELDS=['lastEpisodeNumber','lastEpisodeSeason','nextEpisodeNumber'];
  const ARRAY_FIELDS=['genres','synonyms','altTitles','alternativeTitles'];
  const AGE_FIELDS=['ageRating','age_rating','contentRating','rating'];
  let opening=null;
  function project(cards) {
    if (!Array.isArray(cards) || cards.length>MAX_RECORDS) return [];
    const selected=[];
    for (const card of cards) {
      if (!card || !/^[1-9][0-9]{0,11}$/.test(String(card.id??''))) continue;
      const item={id:String(card.id)};
      const year=root.KomiPlayerCore.titleReleaseYear(card);
      if (year) item.year=year;
      for(const key of STRING_FIELDS) {
        if(key==='id')continue;
        if(typeof card[key]==='string')item[key]=card[key].slice(0,2048);
      }
      for(const key of NUMBER_FIELDS) {
        const number=Number(card[key]);
        if(card[key]!==undefined&&card[key]!==null&&Number.isFinite(number))
          item[key]=number;
      }
      for (const key of AGE_FIELDS) {
        const value = card[key];
        if (typeof value === 'string' || Number.isFinite(value)) item[key] = String(value).slice(0,32);
      }
      if(COUNT_FIELDS.every(key=>Number.isSafeInteger(card[key])&&card[key]>=0&&card[key]<=2147483647))
        for(const key of COUNT_FIELDS) item[key]=card[key];
      // The bot writes numbers; older public snapshots may contain strings.
      // Keep only a bounded positive episode identity, never playback state.
      for(const key of RELEASE_NUMBER_FIELDS) {
        const value=card[key];
        if ((typeof value==='number'||typeof value==='string') &&
            /^[1-9][0-9]{0,4}$/.test(String(value))) item[key]=Number(value);
      }
      for(const key of ARRAY_FIELDS) {
        if(Array.isArray(card[key]))
          item[key]=card[key].filter(x=>typeof x==='string').slice(0,24).map(x=>x.slice(0,180));
      }
      if (card.komiCvhSourceChecked === true) item.komiCvhSourceChecked=true;
      item.episodes=[]; // Public cards never contain premium/player source data.
      selected.push(item);
    }
    return selected;
  }
  async function projectInChunks(cards) {
    if (!Array.isArray(cards) || cards.length > MAX_RECORDS) return [];
    const selected=[];
    for(let offset=0;offset<cards.length;offset+=CHUNK_SIZE) {
      selected.push(...project(cards.slice(offset,offset+CHUNK_SIZE)));
      // Yield between small batches instead of monopolizing the UI thread.
      if (offset+CHUNK_SIZE<cards.length) await new Promise(resolve=>root.setTimeout(resolve,0));
    }
    return selected;
  }
  function open() {
    if (!root.indexedDB) return Promise.resolve(null);
    if(opening)return opening;
    opening=new Promise(resolve=>{
      let request;
      try{request=root.indexedDB.open(NAME,1);}catch{return resolve(null);}
      request.onupgradeneeded=()=>{
        try{
          if(!request.result.objectStoreNames.contains('catalog'))
            request.result.createObjectStore('catalog');
        }catch{}
      };
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>resolve(null);
      request.onblocked=()=>resolve(null);
    });
    return opening;
  }
  async function read() {
    try {
      const db=await open();
      if(!db)return null;
      const payload=await new Promise(resolve=>{
        const transaction=db.transaction('catalog','readonly');
        const store=transaction.objectStore('catalog');
        const request=store.get(RECORD);
        request.onerror=()=>resolve(null);
        transaction.onabort=()=>resolve(null);
        request.onsuccess=()=>{
          const record=request.result;
          if(!record || record.version!==VERSION || !Number.isFinite(record.savedAt) ||
              record.savedAt>Date.now()+60000 || Date.now()-record.savedAt>TTL) return resolve(null);
          // Legacy v4 held one array at this same key. No database migration.
          if(Array.isArray(record.items))
            return resolve(record.items.length>=48&&record.items.length<=MAX_RECORDS ? {legacy:record.items} : null);
          const count=record.count;
          if(!Number.isInteger(count)||count<48||count>MAX_RECORDS)return resolve(null);
          const selected=[];
          const next=offset=>{
            if(offset>=count)return resolve({selected});
            const chunk=store.get(chunkKey(offset/CHUNK_SIZE));
            chunk.onsuccess=()=>{
              try {
                const expected=Math.min(CHUNK_SIZE,count-offset);
                if(!Array.isArray(chunk.result)||chunk.result.length!==expected)return resolve(null);
                const cleaned=project(chunk.result);
                if(cleaned.length!==expected)return resolve(null);
                selected.push(...cleaned);
                next(offset+CHUNK_SIZE);
              }catch{return resolve(null);}
            };
          };
          next(0);
        };
      });
      if(!payload)return null;
      if(payload.selected)return payload.selected;
      const cleaned=await projectInChunks(payload.legacy);
      return cleaned.length===payload.legacy.length?cleaned:null;
    } catch { return null; }
  }
  async function write(cards) {
    if(!Array.isArray(cards) || cards.length<48 || cards.length>MAX_RECORDS)return false;
    try {
      // Yield rendering before processing the public catalog (~3 MB raw).
      await new Promise(resolve=>{
        if(typeof root.requestIdleCallback==='function')
          root.requestIdleCallback(resolve,{timeout:2500});
        else root.setTimeout(resolve,0);
      });
      const db=await open();
      if(!db)return false;
      return await new Promise(resolve=>{
        const transaction=db.transaction('catalog','readwrite');
        const store=transaction.objectStore('catalog');
        const count=cards.length;
        transaction.oncomplete=()=>resolve(true);
        transaction.onerror=()=>resolve(false);
        transaction.onabort=()=>resolve(false);
        const metadata=store.get(RECORD);
        metadata.onsuccess=()=>{
          const oldCount=metadata.result?.count;
          const oldChunks=Number.isInteger(oldCount)&&oldCount>=48&&oldCount<=MAX_RECORDS?
            Math.ceil(oldCount/CHUNK_SIZE):0;
          const next=offset=>{
            try {
              if(offset>=count){
                for(let index=Math.ceil(count/CHUNK_SIZE);index<oldChunks;index++)
                  store.delete(chunkKey(index));
                store.put({version:VERSION,savedAt:Date.now(),count},RECORD);
                return;
              }
              const items=project(cards.slice(offset,Math.min(count,offset+CHUNK_SIZE)));
              if(items.length!==Math.min(CHUNK_SIZE,count-offset)){
                transaction.abort();
                return;
              }
              // Each IDB request clones only one batch, and its success is a
              // new task. One transaction keeps all batches and pointer atomic.
              const request=store.put(items,chunkKey(offset/CHUNK_SIZE));
              request.onsuccess=()=>next(offset+CHUNK_SIZE);
            }catch{transaction.abort();}
          };
          next(0);
        };
      });
    } catch { return false; }
  }
  // IDB cloning and validation belong off the UI thread, including the
  // legacy one-record cache. The worker uses this exact projection and DB
  // format. Only the existing public card payload ever enters this worker.
  if (!root.document && typeof root.importScripts === 'function') {
    root.importScripts('/player-core.js?v=20261206-title-resume');
    let incoming = [];
    root.onmessage = async ({data}) => {
      if (data.kind === 'read') {
        const rows = await read();
        if (rows) for (let i=0;i<rows.length;i+=CHUNK_SIZE)
          root.postMessage({kind:'data',rows:rows.slice(i,i+CHUNK_SIZE)});
        root.postMessage({kind:'done',result:rows?.length || 0});
      } else if (data.kind === 'append') {
        if (!Array.isArray(data.rows) || !data.rows.length || data.rows.length>CHUNK_SIZE ||
            incoming.length+data.rows.length>MAX_RECORDS) {
          root.postMessage({kind:'done',result:false});
          return;
        }
        incoming.push(...data.rows);
        root.postMessage({kind:'next'});
      } else if (data.kind === 'write') {
        const cards=incoming;
        incoming=[];
        if (data.snapshot) {
          let items;
          try {
            if (!root.KomiHomeSnapshot) root.importScripts(
              '/anime-description.js?v=20261209-home-synopsis',
              '/poster-cache-client.js?v=20261209-ssr-v4',
              '/home-release-shelves.js?v=20261209-ssr-v4',
              '/home-discovery.js?v=20261209-home-hero-facts',
              '/komi-home-snapshot.js?v=20261209-v4-local-cleanup'
            );
            items=root.KomiHomeSnapshot.sample(cards,root.KomiPlayerCore.titleReleaseYear,root.KomiPlayerCore.titleTypeLabel);
          } catch {}
          root.postMessage({kind:'snapshot',items});
        }
        root.postMessage({kind:'done',result:await write(cards)});
      }
    };
    return;
  }
  const workerUrl = root.document?.currentScript?.src;
  function background(kind,cards,onSnapshot) {
    if (!workerUrl || typeof root.Worker !== 'function' || !root.indexedDB) return null;
    return new Promise((resolve,reject)=>{
      const worker = new root.Worker(workerUrl);
      const received=[];
      let offset=0,done=false;
      const deadline=root.setTimeout(()=>finish(()=>
        resolve(kind==='read'?null:false)),12000);
      const finish = result => {
        if(done)return;
        done=true;
        root.clearTimeout(deadline);
        worker.terminate();
        result();
      };
      const error = event => {
        event?.preventDefault?.();
        finish(()=>reject(new Error('Public catalog cache worker unavailable')));
      };
      const next = () => {
        if(offset>=cards.length) worker.postMessage({kind:'write',snapshot:Boolean(onSnapshot)});
        else {
          worker.postMessage({kind:'append',rows:cards.slice(offset,offset+CHUNK_SIZE)});
          offset+=CHUNK_SIZE;
        }
      };
      worker.onerror=worker.onmessageerror=error;
      worker.onmessage=({data})=>{
        try {
          if (kind==='read' && data.kind==='data') received.push(...data.rows);
          else if (kind==='write' && data.kind==='next') next();
          else if (kind==='write' && data.kind==='snapshot') onSnapshot?.(data.items);
          else if (data.kind==='done') finish(()=>resolve(kind==='read'
            ? data.result>=48 && data.result===received.length ? received : null
            : data.result===true));
        } catch { error(); }
      };
      try { if(kind==='read') worker.postMessage({kind:'read'}); else next(); }
      catch { error(); }
    });
  }
  root.KomiPublicCatalogCache={
    read:()=>background('read')?.catch(read) ?? read(),
    write:(cards,onSnapshot)=>{
      if (!Array.isArray(cards) || cards.length<48 || cards.length>MAX_RECORDS) return Promise.resolve(false);
      const fallback=()=>{
        onSnapshot?.();
        return write(cards);
      };
      return background('write',cards,onSnapshot)?.catch(fallback) ?? fallback();
    },
    project
  };
})(typeof window==='undefined'?globalThis:window);
