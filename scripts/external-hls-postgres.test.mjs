import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';

const pgPath=process.env.KOMI_TEST_PGLITE;
test('external HLS queues releases and viewer requests and cannot replace stored media', {skip:!pgPath}, async()=>{
  const {PGlite}=await import(pathToFileURL(pgPath).href);
  const db=new PGlite();
  const voice=[{studio_name:'Melvoice',lang:'uk',is_default:true}];
  const hls='https://cdn.partner-fixtures.com/series/master.m3u8';
  try{
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.anime_catalog(shikimori_id bigint primary key,data jsonb); grant select on public.anime_catalog to service_role; insert into public.anime_catalog values(5,'{\"title\":\"Viewer\"}');");
    for(const name of [
      '20261212144238_anime_streams.sql','20261212210241_protect_self_hosted_streams.sql',
      '20261212213057_publish_self_hosted_episode.sql','20261212225610_stream_season_priority_queue.sql',
      '20261212233620_dub_rotation.sql','20261213151310_player_coverage_and_languages.sql',
      '20261213230000_external_hls_resolution.sql',
    ]) await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
    await db.exec("insert into public.anime_catalog values(7,'{\"title\":\"New episode\",\"episodes\":[{\"number\":1}]}'); set role anon;");
    await db.query('select public.request_anime_stream($1,$2)',[5,'Noncanonical title']);
    await assert.rejects(db.query('select * from public.external_stream_resolution_due(6)'),/permission denied/i);
    await assert.rejects(db.query('select public.publish_external_anime_episode($1,$2,$3,$4)',[5,1,hls,voice]),/permission denied/i);
    await db.exec('reset role; set role service_role;');
    const jobs=(await db.query('select * from public.external_stream_resolution_due(6)')).rows;
    assert.deepEqual(jobs.map(x=>x.anime_id).sort(),[5,7]);
    const self={anime_id:7,shikimori_id:7,episode_number:1,source_type:'self_hosted',master_m3u8_url:'https://owned.example.com/master.m3u8'};
    await db.query('select public.publish_self_hosted_episode($1,$2,$3)',[self,[{studio_name:'Original',lang:'ja',is_default:true}],[]]);
    const publish=(...args)=>db.query('select public.publish_external_anime_episode($1,$2,$3,$4) as id',args);
    assert.equal((await publish(7,1,hls,voice)).rows[0].id,null);
    assert.ok((await publish(7,2,hls,voice)).rows[0].id);
    assert.equal((await publish(7,2,'https://other.example.com/different.m3u8',voice)).rows[0].id,null);
    await assert.rejects(publish(5,1,'https://cdn.partner-fixtures.com/secret.m3u8?sig=foo',voice),/Invalid external episode/);
    await assert.rejects(publish(5,1,hls,[{studio_name:'Not default',lang:'ru',is_default:false}]),/Invalid external audio/);
    assert.deepEqual((await db.query('select episode_number,anime_episodes.source_type,master_m3u8_url,lang from public.anime_episodes join public.episode_voices on episode_id=anime_episodes.id order by episode_number')).rows,
      [{episode_number:1,source_type:'self_hosted',master_m3u8_url:self.master_m3u8_url,lang:'ja'},
       {episode_number:2,source_type:'external_hls',master_m3u8_url:hls,lang:'uk'}]);
    await db.query('select public.finish_external_stream_resolution($1,$2)',[5,jobs.find(x=>x.anime_id===5).touched_at]);
    assert.deepEqual((await db.query('select anime_id from public.external_stream_resolution_due(6)')).rows,[{anime_id:7}]);
    const baseUrl='https://official.example.com/ru/master.m3u8';
    const ru={anime_id:5,shikimori_id:5,episode_number:1,source_type:'anilibria',master_m3u8_url:baseUrl};
    await db.query('select public.publish_anime_episode($1,$2)',[ru,[{studio_name:'AniLibria',lang:'ru',is_default:true}]]);
    const uk={...ru,source_type:'self_hosted',master_m3u8_url:'https://owned.example.com/uk/master.m3u8'};
    await db.query('select public.publish_self_hosted_episode($1,$2,$3)',[uk,voice,[]]);
    const voices=()=>db.query("select studio_name,lang,stream_url,episode_voices.source_type,is_default from public.episode_voices join public.anime_episodes on episode_id=anime_episodes.id where anime_id=5 order by lang");
    const expected=[
      {studio_name:'AniLibria',lang:'ru',stream_url:baseUrl,source_type:'anilibria',is_default:false},
      {studio_name:'Melvoice',lang:'uk',stream_url:null,source_type:null,is_default:true},
    ];
    assert.deepEqual((await voices()).rows,expected);
    await db.query('select public.publish_self_hosted_episode($1,$2,$3)',[{...uk,master_m3u8_url:'https://owned.example.com/uk2/master.m3u8'},voice,[]]);
    assert.deepEqual((await voices()).rows,expected);
    await db.exec("update public.anime_episodes set last_opened_at=now()-interval '1 day' where source_type='self_hosted';");
    const rotation=(await db.query('select master_m3u8_url from public.dub_rotation_candidates(null,null)')).rows;
    assert.deepEqual(rotation,[{master_m3u8_url:self.master_m3u8_url}]);
  }finally{await db.close();}
});
