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
  const STRING_FIELDS=[
    'id','title','originalTitle','english','japanese','russian','englishTitle','japaneseTitle','romaji',
    'titleEnglish','titleJapanese','titleRomaji','titleRussian','titleUkrainian','poster','banner',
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
    for(let offset=0;offset<cards.length;offset+=256) {
      selected.push(...project(cards.slice(offset,offset+256)));
      // Yield between small batches instead of monopolizing the UI thread.
      if (offset+256<cards.length) await new Promise(resolve=>root.setTimeout(resolve,0));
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
      const record=await new Promise(resolve=>{
        const transaction=db.transaction('catalog','readonly');
        const request=transaction.objectStore('catalog').get(RECORD);
        request.onsuccess=()=>resolve(request.result||null);
        request.onerror=()=>resolve(null);
        transaction.onabort=()=>resolve(null);
      });
      if(!record || record.version!==VERSION || !Number.isFinite(record.savedAt) ||
          record.savedAt>Date.now()+60000 || Date.now()-record.savedAt>TTL ||
          !Array.isArray(record.items) || record.items.length<48 ||
          record.items.length>MAX_RECORDS) return null;
      const cleaned=await projectInChunks(record.items);
      return cleaned.length===record.items.length ? cleaned : null;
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
      const items=await projectInChunks(cards);
      if(items.length!==cards.length)return false;
      const db=await open();
      if(!db)return false;
      return await new Promise(resolve=>{
        const transaction=db.transaction('catalog','readwrite');
        transaction.objectStore('catalog').put({version:VERSION,savedAt:Date.now(),items},RECORD);
        transaction.oncomplete=()=>resolve(true);
        transaction.onerror=()=>resolve(false);
        transaction.onabort=()=>resolve(false);
      });
    } catch { return false; }
  }
  root.KomiPublicCatalogCache={read,write,project};
})(window);
