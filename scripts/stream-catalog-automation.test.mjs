import assert from 'node:assert/strict';
import {test} from 'node:test';
import {availableEpisodes, editionDownloadLimitBytes, feedAssets, feedSettings, parseDubWorkerArgs, existingDubStatus} from './auto-dub-worker.mjs';
import {appendR2Voices,assertStorageWithinLimit,storageLimitBytes} from './publish-multivoice.mjs';
import {nyaaAssets,studioAudioIndex,torrentFile} from './dub-release-search.mjs';
import {exactMetadataMatch, matchSeasonLinks, matchStandaloneSeasonLinks, providerMetadata} from './stream-season-match.mjs';

const parent = {anime_id:42,title:'Мой тайтл',original_title:'My Title',release_year:'2020',release_type:'TV',seasons:{1:12,2:13}};
const title = (id, english, year, type, count) =>
  ({shikimori:{id},name:{english},year,type:{value:type},episodes_total:count});
const releases = [
  title(42,'My Title',2020,'TV',12), title(43,'My Title 2nd Season',2022,'TV',13),
  title(44,'My Title Season 2',2022,'Movie',13), title(45,'My Title Season 2',2023,'TV',12),
].map(providerMetadata);

test('combines the exact ID and season metadata while leaving ambiguous season links unresolved', () => {
  const imported = new Set([42,43,44,45,46]);
  assert.deepEqual(matchSeasonLinks(parent,releases,imported).map(link => link.stream_anime_id),[42,43]);
  const competing = [...releases,providerMetadata(title(46,'My Title Season 2',2022,'TV',13))];
  assert.deepEqual(matchSeasonLinks(parent,competing,imported).map(link => link.stream_anime_id),[42]);
  assert.deepEqual(matchSeasonLinks({...parent,explicit_links:{2:46}},competing,imported)
    .map(link => link.stream_anime_id),[42,46]);
});

test('adds an independently verified sequel to its unique base card', () => {
  const root = {...parent,seasons:{1:12}};
  const sequel = {...parent,anime_id:43,original_title:'My Title 2nd Season',release_year:'2022',seasons:{1:13}};
  assert.deepEqual(matchStandaloneSeasonLinks([root,sequel],releases,new Set([42,43])), [
    {anime_id:42,season_number:1,stream_anime_id:42},
    {anime_id:42,season_number:2,stream_anime_id:43},
  ]);
});

test('matches releases without a usable ID by exact aliases, year, type and count', () => {
  const card = {...parent,anime_id:43,original_title:'My Title 2nd Season',release_year:'2022',seasons:{1:13}};
  const release = title(undefined,'MY TITLE 2nd Season',2022,'TV',13);
  assert.equal(exactMetadataMatch(release,[card,parent])?.anime_id,43);
  assert.equal(exactMetadataMatch(release,[card,{...card,anime_id:46}]),null);
});

test('joins RSS and JSON assets by exact IDs and episode numbers with independent studio offsets', () => {
  const [video,audio,audio2] = feedSettings(JSON.stringify([
    {kind:'video',url:'https://video.example/index'},
    {kind:'audio',url:'https://studio-a.example/feed',studio:'Студия А',origins:['https://cdn.example']},
    {kind:'audio',url:'https://studio-b.example/feed',studio:'Студия Б'},
  ]));
  const index = (feed,url,episode) => feedAssets(JSON.stringify({items:[{shikimori_id:42,episode,url}]}),feed);
  const rss = `<rss><channel><item><shikimori_id>42</shikimori_id><episode>1</episode>
    <offset_ms>-250</offset_ms><enclosure type="audio/mp4" url="https://cdn.example/track.m4a"/></item></channel></rss>`;
  const assets = [
    ...index(video,'/video.mp4',1), ...feedAssets(rss,audio),
    ...index(audio2,'/track.m4a',2), ...index(audio2,'/track.m4a',1), ...index(audio2,'https://unknown.example/audio',1),
  ];
  const [edition] = availableEpisodes(assets,new Set([42]));
  assert.equal(edition.episode,1);
  assert.deepEqual([...edition.voices.values()].map(voice => voice.offsetMs),[-250,0]);
  assert.equal(assets.length,4);
  assert.throws(() => feedAssets('<!DOCTYPE rss><rss/>',audio),/declarations/);
});

test('caps the production media bucket at 0.85 decimal GB and rejects already over-cap usage', () => {
  assert.equal(storageLimitBytes({MEDIA_S3_BUCKET:'komi-self-hosted'}),850_000_000);
  const limit = storageLimitBytes({MEDIA_S3_BUCKET:'komi-self-hosted',MEDIA_MAX_STORAGE_GB:'9'});
  assert.equal(limit,850_000_000);
  assert.equal(storageLimitBytes({MEDIA_S3_BUCKET:'komi-self-hosted',MEDIA_MAX_STORAGE_GB:'0.5'}),500_000_000);
  assert.doesNotThrow(() => assertStorageWithinLimit(new Map([['ready',850_000_000]]),limit));
  assert.throws(() => assertStorageWithinLimit(new Map([['published',1_482_474_487],['other',767_827_945]]),limit),/no automatic eviction/);
  assert.equal(storageLimitBytes({MEDIA_MAX_STORAGE_GB:'0.5'}),500_000_000);
  assert.throws(() => storageLimitBytes({MEDIA_MAX_STORAGE_GB:'Infinity'}),/positive storage limit/);
});

test('dub-worker rotation stays on by default but the manual flag turns it off', () => {
  assert.equal(parseDubWorkerArgs([]).rotateStorage,true);
  assert.equal(parseDubWorkerArgs(['--shikimori-id','58426']).rotateStorage,true);
  const manual = parseDubWorkerArgs(['--shikimori-id','58426','--max-episodes','1','--no-rotation']);
  assert.equal(manual.target,58426);
  assert.equal(manual.maxEpisodes,1);
  assert.equal(manual.rotateStorage,false);
});

test('temporary source downloads have a separate bounded budget for larger video inputs', () => {
  assert.equal(editionDownloadLimitBytes,2_000_000_000);
  const listing = ' 1|./S01E01.mkv\n  |1500000000 B';
  const asset = {kind:'video',episode:1};
  assert.equal(torrentFile(listing,{remaining:editionDownloadLimitBytes},asset).bytes,1_500_000_000);
  assert.throws(() => torrentFile(listing,{remaining:850_000_000},asset),/remaining download budget/);
  assert.equal(storageLimitBytes({MEDIA_S3_BUCKET:'komi-self-hosted'}),850_000_000);
});

test('Ukrainian RSS and direct VTT feeds preserve the language and select the real tagged track', () => {
  const card={id:42,title:'Rainy Night',episodeCount:12};
  const search={kind:'audio',lang:'uk',labels:['Ukrainian','UKR','UA']};
  const xml=`<rss><channel><item><title>[Amanogawa] Rainy Night - 02 [UKR][WEB-DL]</title>
    <link>https://nyaa.si/download/42.torrent</link><seeders>2</seeders></item></channel></rss>`;
  const [asset]=nyaaAssets(xml,card,search);
  assert.equal(asset.studio,'Amanogawa');
  assert.equal(asset.lang,'uk');
  assert.equal(studioAudioIndex({streams:[
    {codec_type:'audio',tags:{language:'rus',title:'Amanogawa'}},
    {codec_type:'audio',tags:{language:'ukr',title:'Amanogawa'}},
  ]},asset.studio,asset.studioAliases,false,asset.lang),1);
  assert.equal(torrentFile(' 1|./02.mkv\n  |1 B\n 2|./02.vtt\n  |1 B',{remaining:10},
    {kind:'subtitle',batch:true,episode:2}).index,2);
  const [feed]=feedSettings(JSON.stringify([{kind:'subtitle',url:'https://subs.example/index',lang:'uk'}]));
  assert.equal(feedAssets(JSON.stringify({items:[{shikimori_id:42,episode:2,url:'/02.vtt'}]}),feed)[0].lang,'uk');
});

const master='https://media.komianime.online/self-hosted/25013/13/example/master.m3u8';
const external='https://cdn.example/episode.m3u8';
const expected=[{lang:'uk',studio:'AniUA'}];
const row=(studio,stream_url)=>({lang:'uk',studio_name:studio,stream_url});
const episode=(voices,source_type='anilibria',url=external)=>({source_type,master_m3u8_url:url,episode_voices:voices});

test('another Ukrainian studio is not the requested AniUA lane',()=>{
  assert.equal(existingDubStatus(episode([row('Melvoice',external)]),expected),'missing');
  assert.equal(existingDubStatus(episode([row(' ANIUA ',master)]),expected),'existing');
  assert.equal(existingDubStatus(episode([row('AniUA','javascript:invalid')]),expected),'waiting');
  assert.equal(existingDubStatus(episode([row('Melvoice',external)],'self_hosted'),expected),'waiting');
  assert.equal(existingDubStatus(null,[]),'waiting');
});

test('R2 append counts only committed rows pointing at the new exact master',async()=>{
  const rows=[{episode_id:'episode',studio_name:'AniUA',lang:'uk',stream_url:master}];
  const db=(data,error=null)=>({from(table){
    assert.equal(table,'episode_voices');
    return {upsert(input,options) {
      assert.deepEqual(input,rows);
      assert.equal(options.ignoreDuplicates,true);
      return { select(column) {assert.equal(column,'stream_url');return {data,error};} };
    }};
  }});
  assert.equal(await appendR2Voices(db([]),rows,master),0);
  assert.equal(await appendR2Voices(db([{stream_url:external}]),rows,master),0);
  assert.equal(await appendR2Voices(db([{stream_url:master}]),rows,master),1);
  await assert.rejects(appendR2Voices(db(null),rows,master),/Cannot verify/);
});
