import assert from 'node:assert/strict';
import {test} from 'node:test';
import {availableEpisodes} from './auto-dub-worker.mjs';
import {indexedQueries,nyaaAssets,studioAudioIndex,torrentFile} from './dub-release-search.mjs';
import {managedMediaPrefix,rotationPlan,rotateDubStorage} from './dub-storage-rotation.mjs';

const card = {id:42,title:'Тестовый тайтл',originalTitle:'Example Show',year:2020};
const video = {kind:'video'};
const audio = {kind:'audio',studio:'Dream Cast',labels:['Dream Cast']};
const rss = (titles)=>`<rss xmlns:nyaa="https://nyaa.si/xmlns/nyaa"><channel>${titles.map((title,index)=>
  `<item><title>${title}</title><nyaa:seeders>3</nyaa:seeders><link>https://nyaa.si/download/${index+1}.torrent</link></item>`
).join('')}</channel></rss>`;

test('matches exact title, episode, edition and year from RSS before proposing a two-studio mix',()=>{
  const raws = nyaaAssets(rss([
    '[SubsPlease] Example Show - 01 (1080p) [ABCD].mkv',
    '[Erai-raws] Example Show 2nd Season - 01 [1080p]',
    '[SubsPlease] Example Show (2023) - 01 (1080p)',
    '[SubsPlease] Example Show - 01 (1080p) [Hardsub]',
  ]),card,video);
  assert.equal(raws.length,1);
  assert.equal(raws[0].edition,'web');
  const [web,bd] = nyaaAssets(rss([
    'Example Show (2020) - 01 [WEB-DL] [Dream Cast]',
    'Example Show (2020) - 01 [BDRip] [Dream Cast]',
  ]),card,audio);
  assert.equal(web.episode,1);
  assert.equal(bd.edition,'blu-ray');
  assert.equal(availableEpisodes([...raws,bd,{...web,studio:'AniDUB'}],new Set([42])).length,0);
  assert.equal(availableEpisodes([...raws,web,{...web,studio:'AniDUB'}],new Set([42])).length,1);
  assert.equal(studioAudioIndex({streams:[
    {codec_type:'audio',tags:{language:'jpn'}},
    {codec_type:'audio',tags:{language:'rus',title:'Dream Cast'}},
    {codec_type:'audio',tags:{language:'rus',title:'Different mix'}},
  ]},'Dream Cast'),1);
});

const cdn = new URL('https://media.example/bucket/');
const prefix = id=>`self-hosted/${id}/1/12345678-1234-1234-1234-123456789012/`;
const row = id=>({id:String(id),master_m3u8_url:new URL(prefix(id)+'master.m3u8',cdn).href,opened_at:'2026-12-10T08:00:00+00:00'});

test('validates the one-file aria2 listing and exact download size before transfer',()=>{
  const listing = 'Files:\nidx|path/length\n===+==========\n  1|./video.mkv\n   |292KiB (300,000)\n';
  assert.deepEqual(torrentFile(listing,{remaining:400000}),{index:1,path:'video.mkv',bytes:300000});
  assert.throws(()=>torrentFile(listing,{remaining:299999}),/budget/);
  assert.throws(()=>torrentFile(listing+'  2|./sub.ass\n   |34B\n',{remaining:400000}),/one media file/);
  assert.throws(()=>torrentFile(listing.replace('video.mkv','../video.mkv'),{remaining:400000}),/Unsafe torrent/);
});

test('searches all distinct Romaji, English and Russian names for raw video and studios',()=>{
  const queries = indexedQueries({...card,romaji:'Ame no Yoru',englishTitle:'Rainy Night'});
  const raw = queries.filter(item=>item.search.kind==='video').map(item=>item.url);
  assert.deepEqual(raw.map(url=>url.searchParams.get('q')),[
    'Ame no Yoru 1080p','Example Show 1080p','Rainy Night 1080p','Тестовый тайтл 1080p',
  ]);
  assert.ok(raw.every(url=>url.hostname==='nyaa.si' && url.searchParams.get('page')==='rss' && url.searchParams.get('c')==='1_2'));
  assert.ok(queries.some(({search,url})=>search.studio==='AniDUB' && url.searchParams.get('q')==='Rainy Night AniDUB'));
});

test('expands season ranges and named packs while keeping sequels and movies separate',()=>{
  const ongoing = {...card,episodeCount:12};
  const [range,wide,season,wrongSeason] = [
    '[Erai-raws] Example Show - 01-12 [1080p] [Batch]',
    '[Erai-raws] Example Show [1-25] [BDRip] [1080p]',
    '[Erai-raws] Example Show Season 1 BDRip [1080p]',
    '[Erai-raws] Example Show Season 2 [1080p] [BDRip]',
  ].map(title=>nyaaAssets(rss([title]),ongoing,video));
  assert.deepEqual(range.map(asset=>asset.episode),[1,2,3,4,5,6,7,8,9,10,11,12]);
  assert.ok(wide.every(asset=>asset.batch && asset.edition==='blu-ray'));
  assert.equal(wide.length,12);
  assert.equal(season.length,12);
  assert.deepEqual(wrongSeason,[]);
  const movie = '[SubsPlease] Example Show (2020) [1080p]';
  assert.deepEqual(nyaaAssets(rss([movie]),ongoing,video),[]);
  for (const details of [{type:'movie'},{episodes:1}]) {
    const [asset] = nyaaAssets(rss([movie]),{...card,...details},video);
    assert.equal(asset.movie,true);
    assert.equal(asset.episode,1);
  }
});

test('selects the requested file from nested torrents without guessing a duplicate or a different season',()=>{
  const listing = 'Files:\n  1|./Season 1/Example - 01.mkv\n   |20B\n  2|./Season 1/Example - 02.mkv\n   |40B\n'
    +'  3|./Season 1/NCOP.mkv\n   |30B\n  4|./Season 2/Example.S02E02.mkv\n   |50B\n';
  const budget = {remaining:60};
  assert.deepEqual(torrentFile(listing,budget,{episode:2,batch:true,seasonNumber:1}),
    {index:2,path:'Season 1/Example - 02.mkv',bytes:40});
  assert.deepEqual(torrentFile(listing,budget,{episode:2,batch:true,seasonNumber:2}),
    {index:4,path:'Season 2/Example.S02E02.mkv',bytes:50});
  assert.throws(()=>torrentFile(listing+'  5|./Season 1/E02.mkv\n   |22B\n',budget,{episode:2,batch:true}),/matching/);
  const film = '  1|./Film/Example Show.mkv\n   |50B\n  2|./Film/Trailer.mkv\n   |70B\n';
  assert.equal(torrentFile(film,budget,{episode:1,movie:true}).index,1);
});

test('rotation chooses oldest managed media, and avoids deleting anything for an impossible allocation',()=>{
  const profiles = [row(1),row(2),{...row(3),master_m3u8_url:'https://other.example/'+prefix(3)+'master.m3u8'}];
  const objects = new Map([[prefix(1)+'master.m3u8',20],[prefix(1)+'video.m4s',30],[prefix(2)+'master.m3u8',40],
    [prefix(3)+'master.m3u8',30]]);
  assert.deepEqual(rotationPlan(profiles,objects,cdn,65).map(item=>item.id),['1','2']);
  assert.deepEqual(rotationPlan(profiles,objects,cdn,100),[]);
  assert.equal(managedMediaPrefix(profiles[2].master_m3u8_url,cdn),null);
  assert.equal(managedMediaPrefix(row(1).master_m3u8_url+'?token=test',cdn),null);
});

test('resumes incomplete S3 cleanup before retiring another database row',async()=>{
  const first = prefix(1)+'master.m3u8';
  const second = prefix(2)+'master.m3u8';
  const objects = new Map([[first,40],[second,60],['unmanaged',10]]);
  const events = [];
  const context = {
    bucket:'komi-self-hosted',cdn,leaseId:'lease',
    client:{async send(command) {
      const keys = command.input.Delete.Objects.map(item=>item.Key);
      events.push(['s3',...keys]);
      return {};
    }},
    supabase:{
      from(table) {
        assert.equal(table,'retired_dub_streams');
        return {
          select:()=>({eq:()=>({lte:()=>({limit:async()=>({data:[{prefix:prefix(1)}]})})})}),
          delete:()=>({eq:()=>({eq:async(_,key)=>{events.push(['journal',key]);return {};}})}),
        };
      },
      async rpc(name,args) {
        if (name==='dub_rotation_candidates') return {data:[row(2)]};
        assert.equal(name,'retire_dub_stream');
        assert.equal(args.p_lease_id,'lease');
        events.push(['retire',args.p_episode_id]);
        return {data:true};
      },
    },
  };
  await rotateDubStorage(context,objects,70,100);
  assert.deepEqual(events,[['s3',first],['journal',prefix(1)],['retire','2'],['s3',second],['journal',prefix(2)]]);
  assert.deepEqual([...objects.keys()],['unmanaged']);
});
