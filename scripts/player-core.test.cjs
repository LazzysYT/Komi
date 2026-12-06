const {test} = require('node:test');
const assert = require('node:assert/strict');
const {source, finite, seasonEpisodes, createWriter} = require('../player-core');
test('legacy iframe entities and protocol-relative sources are decoded once', () => {
    assert.equal(source('<iframe src="//example.test/player?id=1&amp;episode=2"></iframe>').url, 'https://example.test/player?id=1&episode=2');
    assert.equal(source('https://example.test/a.m3u8?token=x').kind, 'hls');
    assert.equal(source('<iframe src="https://example.test/a.mp4"></iframe>').kind, 'video');
    for (const url of ['javascript:alert(1)', 'http://example.test', 'https://user:pass@example.test', null]) assert.equal(source(url).kind, 'missing');
});
test('unknown and live durations never persist NaN or Infinity', () => {
    for (const value of [NaN, Infinity, -4, undefined]) assert.equal(finite(value), 0);
});
test('padded episode numbers share a row and preserve sources and old progress slots', () => {
    const episodes = [
        {season:1, number:2, url:'https://example.test/2.mp4'},
        {season:1, number:'01', sources:{Dub:'https://example.test/1.m3u8'}},
        {season:1, number:'1', preview:'frame.jpg', sources:{Dub:'https://example.test/1b.mp4', Sub:'https://example.test/1'}},
        {season:2, number:1, url:'https://example.test/s2.mp4'}
    ];
    const [first, second] = seasonEpisodes(episodes, 1);
    assert.equal(first.preview, 'frame.jpg');
    assert.deepEqual(first.slots, [0, 1]);
    assert.deepEqual(second.slots, [2]);
    assert.deepEqual({...first.sources}, {
        Dub:'https://example.test/1.m3u8', 'Dub (2)':'https://example.test/1b.mp4', Sub:'https://example.test/1'
    });
    assert.deepEqual(first.origins['Dub (2)'], {index:2, name:'Dub'});
    assert.deepEqual(second.origins.Default, {index:0, name:'Основной источник'});
});
test('slow persistence is ordered and intermediate updates are coalesced', async () => {
    const calls = [];
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const writer = createWriter(async value => { calls.push(value); if(value === 1) await gate; });
    writer.enqueue('user:anime', 1);
    await Promise.resolve();
    writer.enqueue('user:anime', 2);
    writer.enqueue('user:anime', 3);
    release();
    await writer.flush();
    assert.deepEqual(calls, [1,3]);
});
test('failed write does not block a later snapshot', async () => {
    const errors = [];
    const calls = [];
    const writer = createWriter(async value => {calls.push(value); if(value===1) throw Error('offline');}, e=>errors.push(e.message));
    await writer.enqueue('a',1);
    await writer.enqueue('a',2);
    assert.deepEqual(calls,[1,2]);
    assert.deepEqual(errors,['offline']);
});

test('sample demonstration clips are not accepted as anime video sources', () => {
    for (const url of [
        'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
        'https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4'
    ]) assert.deepEqual(source(url), {url:'', kind:'missing'});
    assert.equal(source('https://media.example.org/anime/1.mp4').kind, 'video');
});
test('approved ad-free sources rank first without losing legacy alternatives', () => {
    const episodes = [
        {season:1,number:1,sources:{Kodik:'https://kodik.example.org/embed/1'}},
        {season:1,number:'01',sources:{'Без рекламы · LicensedPartner · Original':'https://cdn.example.org/1.m3u8',
          Other:'https://other.example.org/embed/1'}}
    ];
    const [episode] = seasonEpisodes(episodes, 1);
    assert.equal(Object.keys(episode.sources)[0], 'Без рекламы · LicensedPartner · Original');
    assert.equal(Object.keys(episode.sources).length, 3);
    assert.equal(episode.sources.Kodik, 'https://kodik.example.org/embed/1');
});

test('strict ad-free selection blocks all non-approved players and preserves alternatives', () => {
    const sources = {
        Kodik:'https://kodik.example.org/embed/123',
        Direct:'https://media.example.org/anime/1.mp4',
        'Без рекламы · Licensed · Original':'https://partner.example.org/anime/1.m3u8'
    };
    const strict = require('../player-core').selectPlaybackSource(sources, {
        adFreeOnly:true, preferredSource:'Kodik', requestedSource:'Direct'
    });
    assert.equal(strict.name,'Без рекламы · Licensed · Original');
    assert.equal(strict.approvedCount,1);
    assert.deepEqual(strict.availableNames,['Без рекламы · Licensed · Original']);
    const normal = require('../player-core').selectPlaybackSource(sources,{adFreeOnly:false,preferredSource:'Kodik'});
    assert.equal(normal.name,'Без рекламы · Licensed · Original');
    const manuallySelected = require('../player-core').selectPlaybackSource(sources,{adFreeOnly:false,requestedSource:'Kodik'});
    assert.equal(manuallySelected.name,'Kodik');
});
test('a generic direct URL or ad-free-labelled iframe never qualifies as verified ad-free', () => {
    const {selectPlaybackSource,verifiedAdFree} = require('../player-core');
    const iframe = 'https://kodik.example.org/embed/1';
    const video = 'https://cdn.example.org/video.mp4';
    assert.equal(verifiedAdFree('Без рекламы · fake',iframe),false);
    assert.equal(verifiedAdFree('Direct',video),false);
    const selection = selectPlaybackSource({
        'Без рекламы · Unsuitable':iframe,
        Direct:video,
        Kodik:iframe
    },{adFreeOnly:true});
    assert.equal(selection.strictBlocked,true);
    assert.equal(selection.url,'');
    assert.deepEqual(selection.availableNames,[]);
    assert.equal(selectPlaybackSource({Direct:video},{adFreeOnly:false}).url,video);
});

test('prioritize signed AniVibe partner iframe only when appropriate and preserve fallback', () => {
    const {selectPlaybackSource}=require('../player-core');
    const sources={
        Kodik:'https://kodik.example/embed/1',
        Direct:'https://media.example/video/1.mp4',
        'AniVibe · партнёрский':'https://player.anivibe.pro/embed?token=temporary'
    };
    const preferred=selectPlaybackSource(sources,{partnerPreferred:'AniVibe · партнёрский'});
    assert.equal(preferred.name,'AniVibe · партнёрский');
    assert.equal(preferred.approvedCount,0);
    const manual=selectPlaybackSource(sources,{requestedSource:'Kodik',partnerPreferred:'AniVibe · партнёрский'});
    assert.equal(manual.name,'Kodik');
    const strict=selectPlaybackSource(sources,{adFreeOnly:true,partnerPreferred:'AniVibe · партнёрский'});
    assert.equal(strict.strictBlocked,true);
    assert.equal(strict.url,'');
    const missing=selectPlaybackSource({Kodik:sources.Kodik,Direct:sources.Direct},{partnerPreferred:'AniVibe · партнёрский'});
    assert.equal(missing.name,'Direct');
});
test('a lookalike external host cannot be selected as AniVibe partner priority',()=>{
    const {selectPlaybackSource}=require('../player-core');
    const s={'AniVibe · партнёрский':'https://anivibe.pro.evil.example/embed',Direct:'https://safe.example/x.mp4'};
    assert.equal(selectPlaybackSource(s,{partnerPreferred:'AniVibe · партнёрский'}).name,'Direct');
});

test('recovery skips aliases of failed media and preserves strict ad-free policy', () => {
    const {fallbackPlaybackSource} = require('../player-core');
    const sources = {
        'Без рекламы · A':'https://media.example/a.mp4',
        'Без рекламы · Alias':'https://media.example/a.mp4',
        'Без рекламы · B':'https://media.example/b.m3u8',
        External:'https://player.example/episode/1'
    };
    assert.equal(fallbackPlaybackSource(sources,'Без рекламы · A',{adFreeOnly:true}).name,'Без рекламы · B');
    delete sources['Без рекламы · B'];
    assert.equal(fallbackPlaybackSource(sources,'Без рекламы · A',{adFreeOnly:true}).name,'');
    assert.equal(fallbackPlaybackSource(sources,'Без рекламы · A').name,'External');
});
test('recovery never hides an approved alias behind an unverified label', () => {
    const {fallbackPlaybackSource} = require('../player-core');
    const sources = {Current:'https://example.test/old', Generic:'https://example.test/new.mp4',
        'Без рекламы · Verified':'https://example.test/new.mp4'};
    assert.equal(fallbackPlaybackSource(sources,'Current',{adFreeOnly:true}).name,'Без рекламы · Verified');
});

test('player grouping separates native, CVH, and Kodik, and keeps accurate track matching', () => {
    const {playbackGroups,playbackGroupSource,playbackVoiceIdentity,selectPlaybackSource} = require('../player-core');
    const sources = {
        'Без рекламы · Озвучка JAM':'https://sample.test/jam.mp4',
        'Озвучка JAM (Плеер CVH)':'https://sample.test/embed/jam',
        'Субтитры JAM (Плеер CVH)':'https://sample.test/embed/jam-sub',
        'Дубляж AniDUB':'https://kodikplayer.com/serial/1',
        'Субтитры AniDUB':'https://kodik.info/serial/2',
        'Некорректный':'javascript:alert(1)'
    };
    const [native,cvh,kodik] = playbackGroups(sources,selectPlaybackSource(sources).availableNames);
    assert.deepEqual([native.label,cvh.label,kodik.label],['KomiAnime','CVH','Kodik']);
    assert.deepEqual(cvh.voices.map(x=>x.label),['JAM','Субтитры JAM']);
    assert.equal(playbackVoiceIdentity('Озвучка JAM (Плеер CVH)'),playbackVoiceIdentity('JAM'));
    assert.equal(playbackGroupSource(cvh,'Без рекламы · Озвучка JAM'),'Озвучка JAM (Плеер CVH)');
    assert.equal(playbackGroupSource(kodik,'Субтитры AniDUB (Плеер CVH)'),'Субтитры AniDUB');
    assert.equal(playbackGroupSource(kodik,'Озвучка JAM'),'Дубляж AniDUB');
    assert.deepEqual(playbackGroups(sources,selectPlaybackSource(sources,{adFreeOnly:true}).availableNames), [native]);
});

test('confirmed languages appear next to players and stay separate from subtitle and unknown tracks',()=>{
    const {playbackGroups,playbackVoiceIdentity}=require('../player-core');
    const tracks={
        'UKR · Озвучка Team':'https://moonanime.art/embed/1',
        'UKR SUB · Team':'https://moonanime.art/embed/2',
        'Русская озвучка':'https://kodikplayer.com/serial/1',
        'Озвучка Team (Плеер Alloha)':'https://alloha.yani.tv/embed/1',
        'Озвучка Unverified':'https://anivibe.pro/player/1'
    };
    const [moon,kodik,alloha,vibe]=playbackGroups(tracks,Object.keys(tracks));
    assert.deepEqual([moon.displayLabel,kodik.displayLabel,alloha.displayLabel,vibe.displayLabel],['MoonAnime · UA / UA субтитры','Kodik · RU','Alloha','AniVibe']);
    assert.deepEqual(moon.voices.map(x=>x.label),['Team · UA','Team · UA субтитры']);
    assert.notEqual(playbackVoiceIdentity('UKR · Team'),playbackVoiceIdentity('RUS · Team'));
    assert.notEqual(playbackVoiceIdentity('UKR · Team'),playbackVoiceIdentity('UKR SUB · Team'));
});

test('a verified Ukrainian team rename keeps episode preference without merging source keys', () => {
    const {playbackGroups, playbackGroupSource, playbackVoiceIdentity, nextEpisodeTranslation} = require('../player-core');
    const previous = 'UKR · Робота Голосом (Плеер Fenix)';
    const current = 'UKR · Рідний Голос (Плеер Fenix)';
    const sub = 'UKR SUB · Рідний Голос (Плеер Fenix)';
    const other = 'UKR · Інша студія (Плеер Fenix)';
    const anotherPlayer = 'UKR · Рідний Голос (Плеер Ashdi)';
    const sources = {
        [other]: 'https://fenixplay.xyz/embed/9-other',
        [sub]: 'https://fenixplay.xyz/embed/9-sub',
        [current]: 'https://fenixplay.xyz/embed/9-voice',
        [anotherPlayer]: 'https://ashdi.vip/embed/9',
    };
    assert.equal(playbackVoiceIdentity(previous), playbackVoiceIdentity(current));
    assert.notEqual(playbackVoiceIdentity(previous), playbackVoiceIdentity(sub));
    assert.notEqual(playbackVoiceIdentity('Робота Голосом'), playbackVoiceIdentity('Рідний Голос'));
    assert.notEqual(playbackVoiceIdentity(previous), playbackVoiceIdentity('UKR · Рідний Голос + Інша студія'));
    const groups = playbackGroups(sources, Object.keys(sources));
    const fenix = groups.find(group => group.key === 'fenix');
    assert.deepEqual(fenix.voices.map(voice => voice.name), [other, sub, current]);
    assert.equal(playbackGroupSource(fenix, previous, 'UKR'), current);
    assert.equal(nextEpisodeTranslation(sources, previous, false), null);
    assert.ok(nextEpisodeTranslation({[sub]: sources[sub]}, previous, false));
    assert.deepEqual(groups.find(group => group.key === 'ashdi').voices.map(voice => voice.name), [anotherPlayer]);
});

test('Ukrainian subtitles are distinct from voice tracks but take priority over another language',()=>{
    const {playbackTrack,selectPlaybackSource}=require('../player-core.js');
    assert.deepEqual(playbackTrack('UKR · Субтитри'),{language:'UKR',subtitles:true,prefix:'UKR · '});
    assert.equal(playbackTrack('RUS · Субтитры').subtitles,true);
    const sources={'RUS · Дубляж':'https://test.example/rus','UKR · Субтитри':'https://test.example/sub'};
    assert.equal(selectPlaybackSource(sources,{preferredAudioLanguage:'UKR'}).name,'UKR · Субтитри');
});
test('preferred language chooses eligible confirmed audio, falls back safely and never overrides explicit selection',()=>{
 const {selectPlaybackSource}=require('../player-core');
 const choices={
  'Неизвестная дорожка':'https://test.example/none',
  'RUS · AniLibria':'https://test.example/ru',
  'UKR SUB · Субтитри':'https://test.example/sub',
  'UKR · Українська студія':'https://test.example/uk',
 };
 const name=opts=>selectPlaybackSource(choices,opts).name;
 assert.equal(name({preferredAudioLanguage:'UKR'}),'UKR · Українська студія');
 assert.equal(name({preferredAudioLanguage:'RUS'}),'RUS · AniLibria');
 assert.equal(name({preferredAudioLanguage:'RUS',requestedSource:'UKR · Українська студія'}),'UKR · Українська студія');
 assert.equal(name({preferredAudioLanguage:'ZXX'}),'Неизвестная дорожка');
 delete choices['UKR · Українська студія'];
 assert.equal(name({preferredAudioLanguage:'UKR'}),'UKR SUB · Субтитри');
 delete choices['UKR SUB · Субтитри'];
 assert.equal(name({preferredAudioLanguage:'UKR'}),'Неизвестная дорожка');
 choices['Без рекламы · RUS · Студия']='https://test.example/approved.mp4';
 choices['UKR · Українська студія']='https://test.example/uk';
 assert.equal(name({preferredAudioLanguage:'UKR',adFreeOnly:true}),'Без рекламы · RUS · Студия');
 assert.equal(name({preferredAudioLanguage:'UKR',adFreeOnly:true,requestedSource:'UKR · Українська студія'}),'Без рекламы · RUS · Студия');
});

test('the common voice selector retains all actual sources and disambiguates equal names by player', () => {
 const {playbackGroups,playbackVoiceChoices,playbackGroupSource} = require('../player-core');
 const sources = {
   'RUS · Studio (Плеер Kodik)':'https://kodikplayer.com/serial/1',
   'RUS · Studio (Плеер Alloha)':'https://alloha.yani.tv/serial/1',
   'UKR SUB · Studio (Плеер Kodik)':'https://kodikplayer.com/serial/2',
   'UKR · Wrong':'javascript:alert(1)'
 };
 const groups=playbackGroups(sources,Object.keys(sources));
 assert.deepEqual(playbackVoiceChoices(groups).map(({label,playerKey})=>[label,playerKey]),[
   ['Studio · RU · Kodik','kodik'],['Studio · UA субтитры','kodik'],['Studio · RU · Alloha','alloha']
 ]);
 assert.equal(playbackGroupSource(groups[0],'','UKR'),'UKR SUB · Studio (Плеер Kodik)');
});

test('legacy parenthetical subtitle labels do not outrank an eligible dub', () => {
    const {playbackTrack, playbackVoiceIdentity, playbackGroups, selectPlaybackSource} = require('../player-core');
    const sub = 'UKR · Рідний Голос (субтитри) (Плеер Ashdi) (2)';
    const dub = 'UKR · Рідний Голос (Плеер Ashdi)';
    const sources = {[sub]:'https://ashdi.vip/embed/10-sub', [dub]:'https://ashdi.vip/embed/10-voice'};
    const options = {preferredAudioLanguage:'UKR'};
    assert.equal(playbackTrack(sub).subtitles,true);
    assert.equal(playbackTrack('RUS · Team (субтитры)').subtitles,true);
    assert.equal(playbackTrack('UKR · Studio (Sub) Special Edit').subtitles,false);
    assert.equal(playbackTrack('UKR · Studio Subs').subtitles,false);
    assert.equal(playbackTrack('Studio (субтитри)').language,'');
    assert.notEqual(playbackVoiceIdentity(sub),playbackVoiceIdentity(dub));
    assert.equal(playbackVoiceIdentity(sub),playbackVoiceIdentity('UKR SUB · Рідний Голос'));
    assert.equal(selectPlaybackSource(sources,options).name,dub);
    assert.equal(selectPlaybackSource(sources,{...options,requestedSource:sub}).name,sub);
    assert.equal(selectPlaybackSource({[sub]:sources[sub]},options).name,sub);
    assert.deepEqual(playbackGroups(sources,Object.keys(sources))[0].voices.map(x=>x.label),
        ['Рідний Голос (2) · UA субтитры','Рідний Голос · UA']);
});


test('resume target respects season slots, completed episodes and next season', () => {
    const {resumeTarget}=require('../player-core');
    const list=[
        {season:1,number:1,slots:[0,1]}, {season:1,number:3,slots:[2]},
        {season:2,number:1,slots:[0]}
    ];
    assert.equal(resumeTarget(list,null),list[0]);
    assert.equal(resumeTarget(list,{season:1,index:1,time:94,duration:100}),list[0]);
    assert.equal(resumeTarget(list,{season:1,index:1,time:95,duration:100}),list[1]);
    assert.equal(resumeTarget(list,{season:1,index:2,time:100,duration:100}),list[2]);
    assert.equal(resumeTarget(list,{season:2,index:0,time:100,duration:100}),list[2]);
    assert.equal(resumeTarget(list,{season:1,index:0,episodeNumber:3,time:0,duration:0}),list[1]);
    assert.equal(resumeTarget(list,{season:1,index:0,time:100,duration:0}),list[0]);
    assert.equal(resumeTarget([],null),null);
});
