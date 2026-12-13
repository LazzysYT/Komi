import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {availableEpisodes,feedAssets,feedSettings} from './auto-dub-worker.mjs';
import {buildMultiVoiceHls} from './build-multi-voice-hls.mjs';
import {alignDubAudio,alignedRussianSubtitle,estimateDubOffset,extractRussianAss,fingerprintOffset,japaneseAudio,matchingDubAudio,originalStudio,russianSubtitle} from './dub-media.mjs';
import {inspectDubMedia,nyaaAssets,torrentFile} from './dub-release-search.mjs';
import {publicMagnet,rutorAssets,rutorDetailMagnet} from './dub-rutor-search.mjs';

const hash = 'a'.repeat(40);
const magnet = `magnet:?xt=urn:btih:${hash}&amp;tr=udp%3A%2F%2Ftracker.example%3A7000%2Fannounce`;
const card = {id:16498,title:'Атака титанов',originalTitle:'Shingeki no Kyojin',seasonNumber:1,year:2013,episodeCount:3};
const row = (title,link='')=>`<tr><td>${link}<a href="/torrent/52/example">${title}</a></td></tr>`;

test('extracts RuTor release rows and scopes a multi-season pack to the selected season',()=>{
  const title = 'Атака титанов / Shingeki no Kyojin [01-04x01-75 из 87] (2013-2021) WEBRip 720p | StudioBand, AniDUB';
  const results = rutorAssets(`<table>${row(title,`<a href="${magnet}">Magnet</a>`)}
    ${row(title.replace('2013-2021','2022'),`<a href="${magnet}">Magnet</a>`)}</table>`,card,'https://new-rutor.org');
  assert.equal(results.length,6);
  assert.deepEqual(new Set(results.map(release=>release.studio)),new Set(['Студийная Банда','AniDUB']));
  assert.ok(results.every(release=>release.requireStudioLabel && release.multiSeason && release.edition==='web'));
  assert.deepEqual([...new Set(results.map(release=>release.episode))],[1,2,3]);
  const listing = '  1|./Season 2/S02E02.mkv\n   |30B\n  2|./Season 1/S01E02.mkv\n   |35B\n';
  assert.equal(torrentFile(listing,{remaining:40},results.find(release=>release.episode===2)).index,2);
  const [detail] = rutorAssets(`<table>${row(title)}</table>`,card,'https://new-rutor.org');
  assert.equal(detail.detailUrl.href,'https://new-rutor.org/torrent/52/example/');
  assert.equal(detail.url,null);
  assert.equal(rutorDetailMagnet(`<a href="${magnet}">Magnet</a>`).searchParams.get('xt'),`urn:btih:${hash}`);
  const another = `magnet:?xt=urn:btih:${'b'.repeat(40)}`;
  assert.equal(rutorDetailMagnet(`<div id="download"><a href="${magnet}">Magnet</a></div><a href="${another}">Related</a>`)
    .searchParams.get('xt'),`urn:btih:${hash}`);
});

test('accepts only public magnet metadata and keeps Nyaa Judas as a clean-video source',()=>{
  const url = publicMagnet(`magnet:?xt=urn:btih:${hash}&tr=http://127.0.0.1/&xs=file:///tmp/test`);
  assert.deepEqual([...url.searchParams.keys()],['xt']);
  assert.equal(publicMagnet(`magnet:?xt=urn:btih:${hash}&xt=urn:btih:${'b'.repeat(40)}`),null);
  const rss = '<rss xmlns:nyaa="https://nyaa.si"><channel><item><title>[Judas] Shingeki no Kyojin - 01 [1080p HEVC]</title>'
    +'<link>https://nyaa.si/download/2.torrent</link><nyaa:seeders>4</nyaa:seeders></item></channel></rss>';
  const [video] = nyaaAssets(rss,card,{kind:'video'});
  assert.equal(video.episode,1);
  assert.deepEqual(availableEpisodes([video],new Set([card.id])),[]);
  assert.equal(availableEpisodes([video],new Set([card.id]),{includeOriginal:true})[0].video,video);
});

test('verifies studio aliases and the 25-second duration threshold',()=>{
  const voice = {studio:'Студийная Банда',studioAliases:['StudioBand'],torrent:true,requireStudioLabel:true};
  const tracks = [
    {codec_type:'audio',duration:'1400',tags:{language:'jpn'}},
    {codec_type:'audio',duration:'1405.000',tags:{language:'rus',title:'Дубляж StudioBand'}},
  ];
  assert.equal(matchingDubAudio({streams:tracks},voice,1400),1);
  assert.equal(matchingDubAudio({streams:tracks},voice,1380),1);
  assert.equal(matchingDubAudio({streams:tracks},voice,1379.99),null);
  assert.equal(matchingDubAudio({streams:tracks}, {...voice,studioAliases:['Dream Cast']},1400),null);
  assert.equal(japaneseAudio({streams:tracks}),0);
  const subtitle = {codec_type:'subtitle',codec_name:'ass',tags:{language:'rus'}};
  const subtitleOnly = {streams:[tracks[0],subtitle],format:{duration:'1403'}};
  assert.equal(matchingDubAudio(subtitleOnly,voice,1400),null);
  assert.equal(alignedRussianSubtitle(subtitleOnly,1400,0),subtitle);
  assert.equal(alignedRussianSubtitle(subtitleOnly,1390,0),null);
  const [feed] = feedSettings('[{"kind":"subtitle","url":"https://subs.example/index"}]');
  const [sub] = feedAssets('{"items":[{"shikimori_id":16498,"episode":1,"edition":"web","lang":"ru","url":"episode.ass"}]}',feed);
  assert.equal(sub.url.href,'https://subs.example/episode.ass');
});

test('aligns an opening delay from silence or a matching audio envelope',()=>{
  assert.equal(estimateDubOffset(17,1,18),-17000);
  assert.equal(estimateDubOffset(17,1,1),null);
  assert.equal(estimateDubOffset(26,1,27),null);
  const original=Array.from({length:700},(_,i)=>Math.sin(i*i*.013)+Math.sin(i*.73));
  const dub=Array(170).fill(0).concat(original);
  assert.equal(fingerprintOffset(original,dub,17),-17000);
  assert.equal(fingerprintOffset(Array(500).fill(0),Array(500).fill(0),0),null);
});

test('detects both signs of a matched 25-second shift at equal duration and rejects an out-of-range hint', async t=>{
  const directory = await mkdtemp(join(tmpdir(),'komi-dub-offset-fixture-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const rate=1000,length=95*rate;
  let seed=41758;
  const levels=Array.from({length:950},()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return 500+seed%13_000;
  });
  const wav=async (name,delay)=>{
    const bytes=Buffer.alloc(44+length*2);
    bytes.write('RIFF',0); bytes.writeUInt32LE(bytes.length-8,4);
    bytes.write('WAVEfmt ',8); bytes.writeUInt32LE(16,16); bytes.writeUInt16LE(1,20);
    bytes.writeUInt16LE(1,22); bytes.writeUInt32LE(rate,24); bytes.writeUInt32LE(rate*2,28);
    bytes.writeUInt16LE(2,32); bytes.writeUInt16LE(16,34);
    bytes.write('data',36); bytes.writeUInt32LE(length*2,40);
    for(let i=0;i<length;i++){
      const level=levels[Math.floor(i/100)-delay] ?? 0;
      bytes.writeInt16LE(i%2 ? level : -level,44+i*2);
    }
    const path=join(directory,name);
    await writeFile(path,bytes);
    return {path,index:0,duration:95};
  };
  const original=await wav('reference.wav',0);
  const delayed=await wav('delay.wav',250);
  assert.equal(await alignDubAudio(original,delayed),-25_000);
  assert.equal(await alignDubAudio(delayed,original),25_000);
  assert.equal(await alignDubAudio(original,{...delayed,duration:120,offsetMs:-26_000}),null);
});

test('extracts a real Russian ASS track and packages only the selected Japanese audio as HLS', async t=>{
  const directory = await mkdtemp(join(tmpdir(),'komi-jp-ass-fixture-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const subtitle = join(directory,'in.ass');
  await writeFile(subtitle,[
    '[Script Info]','ScriptType: v4.00+','[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Default,Arial,20,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1',
    '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    'Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,Проверка русских субтитров',
  ].join('\n'));
  const input = join(directory,'episode.mkv');
  execFileSync(process.env.FFMPEG_PATH || 'ffmpeg',[
    '-v','error','-f','lavfi','-i','color=blue:s=160x90:r=24:d=3','-f','lavfi','-i','sine=frequency=440:duration=3',
    '-f','lavfi','-i','sine=frequency=1000:duration=3','-i',subtitle,'-map','0:v','-map','2:a','-map','1:a',
    '-map','3:s','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-c:s','copy',
    '-metadata:s:a:0','language=eng','-metadata:s:a:1','language=jpn','-metadata:s:s:0','language=rus',input,
  ],{windowsHide:true,timeout:30000});
  const meta = await inspectDubMedia(input);
  assert.equal(japaneseAudio(meta),1);
  const output = join(directory,'extracted.ass');
  assert.equal(await extractRussianAss(input,russianSubtitle(meta),output),true);
  assert.match(await readFile(output,'utf8'),/Проверка русских субтитров/);
  const hls = await buildMultiVoiceHls({videoPath:input,voices:[{studio:originalStudio,path:input,audioIndex:1,lang:'ja'}],
    outputDir:join(directory,'hls')});
  const master = await readFile(hls.masterPath,'utf8');
  assert.match(master,/NAME="Оригинал \(JP\)"/);
  assert.match(master,/LANGUAGE="ja"/);
  assert.equal(master.match(/TYPE=AUDIO/g).length,1);
});
