import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium, devices, webkit } from 'playwright';
import { buildMultiVoiceHls } from './build-multi-voice-hls.mjs';

const run = promisify(execFile);
const repo = fileURLToPath(new URL('../', import.meta.url));
const media = await mkdtemp(join(tmpdir(), 'komi-player-e2e-'));
const hls = join(media, 'hls');
const titleId = 501;
const hostId = '64ca8b12-5ef4-433e-aa15-cb1344ffa9c7';
const party = { id: 'c5f04a8f-6395-4614-a802-c1a4d09ed61e', host: hostId, name: 'Тест комнаты',
  anime_id: String(titleId), episode: 0, source: 'Komi HLS', position: 0, playing: false, messages: [],
  changed_at: new Date().toISOString() };
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.m3u8': 'application/vnd.apple.mpegurl', '.m4s': 'video/iso.segment', '.mp4': 'video/mp4',
  '.wasm': 'application/wasm', '.ass': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.json': 'application/json' };
const usingWebKit = process.argv.includes('webkit');
const requireNative = process.env.KOMI_REQUIRE_NATIVE_HLS === '1';
const publicSite = process.env.KOMI_PLAYER_LIVE_ORIGIN;
const responses = [];
let browser;
let server;

async function generateMedia() {
  const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
  const video = join(media, 'video.mp4');
  await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=blue:s=480x270:r=24:d=16',
    '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '96', video]);
  const voices = [];
  for (const [frequency, studio, lang] of [[440, 'Студийная Банда', 'ru'], [550, 'Оригинал', 'ja'], [660, 'Amanogawa', 'uk']]) {
    const audio = join(media, `audio-${frequency}.mkv`);
    await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=f=${frequency}:r=48000:d=16`,
      '-c:a', 'pcm_s16le', audio]);
    voices.push({ path: audio, studio, lang });
  }
  await buildMultiVoiceHls({ videoPath: video, voices, outputDir: hls });
  const fullMaster=await readFile(join(hls,'master.m3u8'),'utf8');
  const alternative=fullMaster.split('\n').filter(line=>!line.startsWith('#EXT-X-MEDIA:') || line.includes('LANGUAGE="uk"'))
    // HLS requires AUTOSELECT=YES whenever DEFAULT=YES (RFC 8216, §4.3.4.1).
    .map(line=>line.startsWith('#EXT-X-MEDIA:') && line.includes('LANGUAGE="uk"')
      ? line.replace('DEFAULT=NO','DEFAULT=YES').replace('AUTOSELECT=NO','AUTOSELECT=YES') : line).join('\n');
  await writeFile(join(hls,'alternate.m3u8'),alternative);
  await writeFile(join(hls, 'sample.ass'), `[Script Info]
ScriptType: v4.00+
PlayResX: 480
PlayResY: 270
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Liberation Sans,24,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,2,16,16,12,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:15.00,Default,,0,0,0,,{\\an8\\pos(240,40)}Тест ASS
`);
}

function sendFile(request, response, bytes, contentType) {
  const headers = { 'Content-Type': contentType, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' };
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? '');
  if (range) {
    const start = Number(range[1]);
    const end = range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
    if (start > end) return response.writeHead(416, { 'Content-Range': `bytes */${bytes.length}` }).end();
    return response.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${bytes.length}`,
      'Content-Length': end - start + 1 }).end(request.method === 'HEAD' ? undefined : bytes.subarray(start, end + 1));
  }
  response.writeHead(200, { ...headers, 'Content-Length': bytes.length }).end(request.method === 'HEAD' ? undefined : bytes);
}

async function startServer() {
  server = createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      const isMedia = pathname.startsWith('/__player_test/');
      const root = isMedia ? hls : repo;
      const path = isMedia ? pathname.slice('/__player_test'.length) : pathname === '/' ? '/index.html' : pathname;
      const file = resolve(root, '.' + path);
      if (!file.startsWith(resolve(root) + sep)) return response.writeHead(404).end();
      if (pathname.startsWith('/api/')) return response.writeHead(200, { 'Content-Type': 'application/json' }).end('[]');
      sendFile(request, response, await readFile(file), mime[extname(file)] || 'application/octet-stream');
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

async function openPage(local, width, user = null, separate = false) {
  const base = publicSite || local;
  const page = await browser.newPage({ ...(usingWebKit ? devices['iPhone SE'] : {}), deviceScaleFactor: 1,
    viewport: { width, height: 800 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(15000);
  page.on('response', response => {
    if (/\.(?:wasm|ass|m3u8)$/.test(new URL(response.url()).pathname)) {
      responses.push({ path: new URL(response.url()).pathname, status: response.status() });
    }
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === base) {
      if (publicSite && url.pathname.startsWith('/__player_test/')) {
        const range = route.request().headers().range;
        const response = await fetch(local + url.pathname + url.search, {headers:range ? {Range:range} : {}});
        const body = Buffer.from(await response.arrayBuffer());
        if (page.isClosed()) return;
        try {
          return await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body});
        } catch (error) {
          if (!page.isClosed() && !/Target .*closed|Route is already handled|Request was cancelled/i.test(error.message)) throw error;
          return;
        }
      }
      return route.continue();
    }
    if (url.hostname === 'kodikplayer.com') return route.fulfill({ contentType: 'text/html', body: '<p>Kodik fixture</p>' });
    return route.abort();
  });
  await page.exposeFunction('testPartyRpc', (name, payload) => {
    if (name !== 'komi_party') return { data: name === 'komi_party_queue' ? { items: [] } : [] };
    if (payload.action === 'state') Object.assign(party, payload.args, { changed_at: new Date().toISOString() });
    return { data: { ...party, server_now: new Date().toISOString() } };
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof openWatchModal === 'function' && typeof KomiStreams === 'object');
  await page.evaluate(({ titleId, hostId, user, separate }) => {
    const stream = { id: 'fixture-stream', anime_id: titleId, shikimori_id: titleId, episode_number: 1,
      master_m3u8_url: location.origin + '/__player_test/master.m3u8', op_start: 1, op_end: 5, source_type: 'self_hosted',
      episode_voices: [{ studio_name: 'Студийная Банда', lang:'ru', is_default: true }, { studio_name: 'Оригинал', lang:'ja' },
        {studio_name:'Amanogawa',lang:'uk'}],
      episode_subtitles: [
        {id:'ru',label:'Русские',lang:'ru',ass_url:location.origin + '/__player_test/sample.ass'},
        {id:'uk',label:'Українські',lang:'uk',ass_url:location.origin + '/__player_test/sample.ass?lang=uk'},
      ] };
    if(separate) stream.episode_voices.find(v=>v.lang==='uk').stream_url=location.origin+'/__player_test/alternate.m3u8';
    const anime = { id: String(titleId), shikimoriId: titleId, title: 'Тест Komi', genres: [], screenshots: [],
      komiDetailsLoaded: true, episodes: [1, 2].map(number => (
        { season: 1, number, sources: { Kodik: 'https://kodikplayer.com/serial/test-' + number } }
      )).concat({season:2,number:1,sources:{Kodik:'https://kodikplayer.com/serial/test-second-season'}}) };
    // The live home page refresh can replace animeList after injection.
    window.openPlayerTestEpisode = (index, season = null) => {
      komiDirectWatchTitle = anime;
      return openWatchModal(anime.id, season, index);
    };
    window.openPlayerTestParty = (state) => {
      animeList = [...animeList.filter(item => String(item.id) !== anime.id), anime];
      return enterParty(state);
    };
    if (user) currentUser = { authUserId: user === 'host' ? hostId : 'c21c5ac5-b7fd-4951-a4bb-ef28fcdbfe35', username: user };
    _supabase = {
      from(table) {
        let related = false;
        const query = { then: resolve => Promise.resolve({data:table === 'anime_episodes' ?
          [related ? {...stream,id:'fixture-season-2',anime_id:titleId+1,shikimori_id:titleId+1,
            master_m3u8_url:stream.master_m3u8_url+'?season=2'} : stream] :
          table === 'stream_season_links' ? [{season_number:1,stream_anime_id:titleId},{season_number:2,stream_anime_id:titleId+1}] : []
        }).then(resolve) };
        for (const method of ['select', 'or', 'not', 'order', 'abortSignal', 'eq', 'limit', 'maybeSingle']) query[method] = () => query;
        query.in = () => { related = true; return query; };
        return query;
      },
      rpc: (name, payload) => {
        if (name === 'request_anime_stream') window.testQueueRequest = payload;
        return window.testPartyRpc(name, payload);
      },
    };
  }, { titleId, hostId, user, separate });
  return page;
}

async function testWatchPage(local, width) {
  const page = await openPage(local, width);
  try {
    if (width<768) {
      await page.locator('#komiJourneyAccount').click();
      const menu = page.locator('#komiQuickAccess');
      assert.equal(await menu.locator('[data-komi-language]').count(),0);
      await menu.locator('.komi-quick-heading [data-komi-quick-close]').click();
      const locale = page.locator('.komi-top-account > [data-komi-language]');
      await locale.locator('[data-lang=uk]').click();
      await page.waitForFunction(lang=>document.documentElement.lang===lang,'uk');
      await locale.locator('[data-lang=ru]').click();
      await page.waitForFunction(lang=>document.documentElement.lang===lang,'ru');
    }
    await page.evaluate(() => window.openPlayerTestEpisode(0));
    await page.waitForFunction(() => document.querySelector('#komiNativeStream video')?.duration > 15);
    const player = page.locator('#komiNativeStream .anime-player');
    const video = player.locator('video');
    assert.deepEqual(await page.locator('#komiStreamVoices span').allTextContents(),
      ['RU · Студийная Банда','JP · Оригинал','UA · Amanogawa']);
    const native = await video.evaluate(element => !element.currentSrc.startsWith('blob:') && !!element.audioTracks);
    if (requireNative) assert.ok(native, 'Mobile WebKit must use native HLS with an AudioTrackList');
    if (native) {
      await player.locator('.anime-player__center').click();
      await page.waitForFunction(() => {
        const media=document.querySelector('#komiNativeStream video');
        return media && !media.paused && media.readyState>=2;
      });
      await video.evaluate(element => element.pause());
    }
    await video.evaluate(element => { element.currentTime = 2; });
    await page.waitForFunction(() => {
      const media=document.querySelector('#komiNativeStream video');
      return media && !media.seeking && Math.abs(media.currentTime-2)<.2;
    });
    await player.getByRole('button', { name: 'Пропустить опенинг' }).click();
    await page.waitForFunction(() => Math.abs(document.querySelector('#komiNativeStream video').currentTime - 5) < 0.2);
    await player.getByRole('button', { name: 'Настройки' }).click();
    const voices = player.getByLabel('Озвучка',{exact:true});
    await voices.locator('option').nth(2).waitFor({state:'attached'});
    assert.equal(await voices.locator('optgroup[label="Українська"] option').count(),1);
    const initial = Number(await voices.inputValue());
    const ua = await voices.locator('optgroup[label="Українська"] option').getAttribute('value');
    for (const track of [ua, initial]) {
      const [selected] = await voices.selectOption(String(track));
      const studio = await voices.locator('option:checked').textContent();
      await page.waitForFunction(label => document.querySelector('.anime-player__voice')?.textContent === label, studio);
      if (native) {
        assert.deepEqual(await video.evaluate(element => Array.from(element.audioTracks)
          .flatMap((audio, index) => audio.enabled ? [String(index)] : [])), [selected]);
      }
      assert.ok(Math.abs(await video.evaluate(element => element.currentTime) - 5) < 0.35);
    }
    const subtitles = player.getByLabel('Субтитры',{exact:true});
    assert.equal(await subtitles.locator('optgroup[label="Українська"] option').count(),1);
    await subtitles.selectOption('uk');
    await page.waitForFunction(() => Number.parseInt(document.querySelector('canvas.JASSUB')?.style.width, 10) > 0);
    assert.ok(Math.abs(await video.evaluate(element => element.currentTime) - 5) < 0.35);
    await subtitles.selectOption('ru');
    await player.getByRole('button', { name: 'Настройки' }).click();
    await page.evaluate(() => document.querySelector('.komi-top-account [data-lang=uk]').click());
    await player.getByRole('button',{name:'Озвучення та субтитри'}).click();
    assert.equal(await page.evaluate(() => localStorage.getItem('komi_lang')), 'uk');
    const ukrainianVoice = player.getByLabel('Озвучення',{exact:true});
    await ukrainianVoice.selectOption(ua);
    await player.locator('.anime-player__studio').filter({hasText:'UA · Amanogawa'}).waitFor();
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('komi.player.audio'))),
      {label:'Amanogawa',lang:'uk'});
    await player.getByRole('button',{name:'Озвучення та субтитри'}).click();
    await player.locator('.anime-player__screen').evaluate(screen => {
      const rect = screen.getBoundingClientRect();
      const options = {bubbles:true,pointerType:'touch',clientX:rect.left+rect.width*.75,clientY:rect.top+12};
      for (let tap=0;tap<2;tap++) {
        screen.dispatchEvent(new PointerEvent('pointerdown',options));
        screen.dispatchEvent(new PointerEvent('pointerup',options));
      }
    });
    await page.waitForFunction(() => Math.abs(document.querySelector('#komiNativeStream video').currentTime - 15) < .2);
    await page.evaluate(() => document.querySelector('.komi-top-account [data-lang=ru]').click());
    const toolbar = player.locator('.anime-player__toolbar');
    await toolbar.scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.ok(await toolbar.evaluate(element => {
      const toolbar = element.getBoundingClientRect();
      const nav = document.querySelector('nav[aria-label="Основная навигация"]')?.getBoundingClientRect();
      return !nav?.width || nav.top >= toolbar.bottom - 1 || nav.bottom <= toolbar.top;
    }), 'The mobile navigation overlaps the playback controls');
    await page.evaluate(() => window.openPlayerTestEpisode(1, 1));
    const iframe = page.locator('#watchModalContent .player-wrapper iframe');
    await iframe.waitFor();
    assert.match(await iframe.getAttribute('src'), /kodikplayer\.com\/serial\/test-2/);
    await page.waitForFunction(id => window.testQueueRequest?.p_shikimori_id === id, titleId);
    await page.evaluate(() => window.openPlayerTestEpisode(0, 2));
    await page.waitForFunction(() => document.querySelector('#komiNativeStream video')?.duration > 15);
    assert.match(await page.locator('.komi-player-heading').innerText(), /Сезон 2/);
    if (native && await video.evaluate(element => element.audioTracks.length===0))
      await player.locator('.anime-player__center').click();
    try {
      await player.locator('.anime-player__studio').filter({hasText:'UA · Amanogawa'}).waitFor();
    } catch (error) {
      console.error('Restored audio', await video.evaluate(element => ({
        ready: element.readyState,
        tracks: Array.from(element.audioTracks || [], track => ({
          label:track.label,language:track.language,enabled:track.enabled,
        })),
        preference:localStorage.getItem('komi.player.audio'),
      })));
      throw error;
    }
    console.log(`${usingWebKit ? 'WebKit' : 'Chromium'} ${width}px: ${native ? 'native' : 'MSE'} HLS, UA/RU, studio switch, double tap, opening, ASS, layout, Kodik`);
  } finally {
    await page.close();
  }
}

async function testParty(local) {
  const host = await openPage(local, 1200, 'host');
  const guest = await openPage(local, 375, 'guest');
  for (const page of [host, guest]) {
    await page.evaluate(state => window.openPlayerTestParty(state), { ...party, server_now: new Date().toISOString() });
    await page.waitForFunction(() => document.querySelector('#komiPartyStream video')?.duration > 15);
  }
  const player = host.locator('#komiPartyStream .anime-player');
  await player.locator('video').evaluate(video => { video.currentTime = 5; });
  await guest.waitForFunction(() => Math.abs(document.querySelector('#komiPartyStream video')?.currentTime - 5) < 0.25);
  await player.getByRole('button', { name: 'Продолжить', exact: true }).click();
  await guest.waitForFunction(() => document.querySelector('#komiPartyStream video')?.paused === false
    || document.querySelector('#partyUnlock')?.hidden === false);
  if (await guest.locator('#partyUnlock').isVisible()) await guest.locator('#partyUnlock').click();
  await guest.waitForFunction(() => document.querySelector('#komiPartyStream video')?.paused === false);
  await player.getByRole('button', { name: 'Пауза', exact: true }).click();
  await guest.waitForFunction(() => document.querySelector('#komiPartyStream video')?.paused === true);
  assert.equal(party.playing, false);
  await Promise.all([host.close(), guest.close()]);
  console.log('Watch Party: seek, play and pause across two tabs');
}

async function testPublishedCatalogue() {
  const page = await browser.newPage({ ...(usingWebKit ? devices['iPhone SE'] : {}) });
  try {
    const watch = (id,episode=1) => page.goto(`${publicSite}/anime/${id}?season=1&episode=${episode}&autoplay=1#player`, {
      waitUntil: 'domcontentloaded',
    });
    const hlsId = Number(process.env.KOMI_PLAYER_LIVE_HLS_ID || 26);
    await watch(hlsId);
    const player = page.locator('#komiNativeStream .anime-player');
    await page.waitForFunction(() => document.querySelector('#komiNativeStream video')?.duration > 0);
    const timing = await page.evaluate(async id => {
      const episodes = await KomiStreams.read(_supabase, komiFindWatchTitle(id));
      const target = episodes.find(episode => episode.episode_number === 1);
      return { start: target?.op_start, end: target?.op_end };
    }, hlsId);
    assert.ok(timing.end > timing.start);
    await player.locator('video').evaluate((video, time) => { video.currentTime = time; }, timing.start + 1);
    await player.getByRole('button', { name: 'Пропустить опенинг' }).click();
    await page.waitForFunction(end => Math.abs(document.querySelector('#komiNativeStream video')?.currentTime - end) < 0.4, timing.end);
    const fallbackIds = process.env.KOMI_PLAYER_LIVE_KODIK_ID ? [Number(process.env.KOMI_PLAYER_LIVE_KODIK_ID)] : [16498,7];
    const fallback = await page.evaluate(async ids => {
      for (const id of ids) {
        const {data:catalog,error:catalogError} = await _supabase.from('anime_catalog').select('data').eq('shikimori_id',id).maybeSingle();
        const {data:streams,error:streamError} = await _supabase.from('anime_episodes').select('episode_number')
          .eq('anime_id',id).not('master_m3u8_url','is',null);
        if (catalogError || streamError) throw new Error('Could not inspect available live playback samples');
        const native = new Set(streams.map(row=>row.episode_number));
        const episode = catalog?.data?.episodes?.find(item=>KomiPlayerCore.episodeSeason(item)===1 &&
          !native.has(KomiPlayerCore.episodeNumber(item)) && Object.values(item.sources || {}).some(source=>/https?:\/\/[^/]*kodik/i.test(String(source))));
        if (episode) return {id,number:KomiPlayerCore.episodeNumber(episode)};
      }
      return null;
    },fallbackIds);
    assert.ok(fallback,'No catalogue episode with Kodik and without a self-hosted stream');
    await watch(fallback.id,fallback.number);
    const iframe = page.locator('#watchModalContent .player-wrapper iframe');
    await iframe.waitFor();
    assert.match(await iframe.getAttribute('src'), /kodik/i);
    console.log('Live catalogue: HLS, skip opening and Kodik fallback');
  } finally {
    await page.close();
  }
}

async function testSeparateVoices(local) {
  const page=await openPage(local,375,null,true);
  const mediaRequests=[];
  page.on('response',response=>{
    const path=new URL(response.url()).pathname;
    if(path.startsWith('/__player_test/')) mediaRequests.push({path,status:response.status()});
  });
  page.on('requestfailed',request=>{
    const path=new URL(request.url()).pathname;
    if(path.startsWith('/__player_test/')) mediaRequests.push({path,failure:request.failure()?.errorText});
  });
  try {
    await page.evaluate(()=>window.openPlayerTestEpisode(0));
    const scope=page.locator('#komiNativeStream .anime-player');
    const video=scope.locator('video');
    await page.waitForFunction(()=>document.querySelector('#komiNativeStream video')?.duration>15);
    const before=await video.elementHandle();
    await before.evaluate(v=>{
      const started=performance.now();
      const trace=[];
      const record=event=>{
        const wrap=document.querySelector('#watchModalContent');
        trace.push({
          ms:Math.round(performance.now()-started),event,connected:v.isConnected,
          fallback:Boolean(wrap?.querySelector('iframe, .anime-player--fallback')),
          source:v.currentSrc,requested:v.getAttribute('src'),time:v.currentTime,
          paused:v.paused,seeking:v.seeking,ready:v.readyState,network:v.networkState,
          error:v.error?{code:v.error.code,message:v.error.message}:null,
          seekable:Array.from({length:v.seekable.length},(_,i)=>[v.seekable.start(i),v.seekable.end(i)]),
        });
        if(trace.length>80) trace.shift();
      };
      window.separateHlsTrace=()=>{record('snapshot');return trace;};
      for(const name of ['error','abort','emptied','loadstart','loadedmetadata','loadeddata','canplay',
        'seeking','seeked','stalled','suspend','playing','pause']) v.addEventListener(name,()=>record(name));
      let fallback=false, connected=v.isConnected;
      new MutationObserver(()=>{
        const current=Boolean(document.querySelector('#watchModalContent iframe, #watchModalContent .anime-player--fallback'));
        if(connected===v.isConnected && fallback===current) return;
        connected=v.isConnected; fallback=current;
        record(current?'fallback-mounted':connected?'video-mounted':'video-removed');
      }).observe(document.querySelector('#watchModalContent') || document.body,{childList:true,subtree:true});
      record('initial');
    });
    await video.evaluate(v=>{v.pause();v.currentTime=7;});
    await page.waitForFunction(()=>{const v=document.querySelector('#komiNativeStream video');return v?.paused&&!v.seeking&&Math.abs(v.currentTime-7)<0.4;});
    await scope.locator('.anime-icon-button').filter({has:page.locator('.anime-icon--settings')}).click();
    const select=scope.locator('select').filter({has:page.locator('option',{hasText:'Amanogawa'})});
    const swapTo=(name)=>page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/'+name+'.m3u8')&&r.ok());
    await Promise.all([swapTo('alternate'),select.selectOption({label:'Amanogawa'})]);
    await page.waitForFunction(()=>{const v=document.querySelector('#komiNativeStream video');return v?.paused&&!v.seeking&&v.readyState>=2&&Math.abs(v.currentTime-7)<0.4;});
    assert.ok(await video.evaluate((v,old)=>v===old,before),'Source switching must keep the same video element');
    const settings=scope.locator('.anime-icon-button').filter({has:page.locator('.anime-icon--settings')});
    await settings.click();
    await video.evaluate(v=>{v.muted=true;});
    await scope.locator('.anime-player__center').click();
    await page.waitForFunction(()=>{const v=document.querySelector('#komiNativeStream video');return v&&!v.paused;});
    await settings.click();
    await Promise.all([swapTo('master'),select.selectOption('0')]);
    await page.waitForFunction(()=>{const v=document.querySelector('#komiNativeStream video');return v&&!v.paused&&!v.seeking&&v.readyState>=2&&v.currentTime>=6.7&&v.currentTime<10;});
    assert.ok(await video.evaluate((v,old)=>v===old,before));
    await Promise.all([swapTo('alternate'),select.selectOption({label:'Amanogawa'})]);
    await video.evaluate(v=>v.pause());
    const mount = (testCase, expected) => Promise.all([
      page.waitForRequest(request=>{
        const url=new URL(request.url());
        return url.pathname.endsWith('.m3u8') && url.searchParams.get('voicefixture')===testCase;
      }),
      page.evaluate(async (fixture)=>{
        window.komiSavedVoiceProbe?.unmount();
        const node=document.querySelector('#komiSavedVoiceProbe') ?? document.body.appendChild(document.createElement('div'));
        node.id='komiSavedVoiceProbe';
        const src=id=>location.origin+'/__player_test/'+id+'.m3u8?voicefixture='+fixture;
        const ru={lang:'ru',studio_name:'Студийная Банда',is_default:true};
        const alt=fixture==='missing' ? {lang:'ja',studio_name:'Оригинал'} :
          {lang:'uk',studio_name:fixture==='different'?'Melvoice':'Amanogawa'};
        const engine=await window.KomiStreams.load();
        window.komiSavedVoiceProbe=engine.mount(node,{
          title:'Saved voice fixture',progressKey:false,restoreSeparateVoice:fixture!=='party',
          episode:{id:'voice-'+fixture,episode_number:2,master_m3u8_url:src('master'),
            episode_voices:[ru,{...alt,stream_url:src('alternate')}]},
        });
      },testCase),
    ]).then(([request])=>assert.ok(new URL(request.url()).pathname.endsWith('/'+expected+'.m3u8'),testCase+': first requested manifest'));
    await mount('exact','alternate');
    await mount('different','alternate');
    await mount('missing','master');
    await mount('after-missing','alternate');
    await mount('party','master');
    await page.evaluate(()=>window.komiSavedVoiceProbe?.unmount());
    console.log((usingWebKit?'WebKit':'Chromium')+': separate UA/RU preserves seek/play state, restores saved language on the next episode, and keeps Watch Party source');
  }catch(error){
    console.error('Separate HLS trace:',JSON.stringify(await page.evaluate(()=>window.separateHlsTrace?.()).catch(()=>null)));
    console.error('Separate HLS requests:',JSON.stringify(mediaRequests.slice(-40)));
    throw error;
  }finally{await page.close();}
}

try {
  await generateMedia();
  const local = await startServer();
  browser = await (usingWebKit ? webkit : chromium).launch(usingWebKit ? { headless: true } : {
    headless: true, executablePath:process.env.KOMI_CHROMIUM||undefined,
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  if (!process.argv.includes('--separate-voices-only')) {
    for (const width of [320, 375, 1280]) await testWatchPage(local, width);
    assert.ok(responses.some(item => item.path.endsWith('.wasm') && item.status === 200));
    assert.ok(responses.some(item => item.path.endsWith('.ass') && item.status === 200));
    assert.ok(responses.some(item => item.path.endsWith('master.m3u8') && [200, 206].includes(item.status)));
    assert.ok(responses.every(item => item.status < 400), JSON.stringify(responses));
    await testParty(local);
  }
  await testSeparateVoices(local);
  if (publicSite) await testPublishedCatalogue();
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(media, { force: true, recursive: true });
}
