'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');

const root=path.resolve(__dirname,'..');
const origin='https://komi-embed.test';
const provider='https://preview.test/embed';
test('legacy Komi shell mounts only after consent, including after a direct media failure', {timeout:90000}, async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||undefined});
  try {
    for(const width of [375,1440]) {
      const page=await browser.newPage({viewport:{width,height:850},hasTouch:width===375});
      try {
        page.setDefaultTimeout(12000);
        const embedRequests=[];
        let rejectDirect;
        const failedMedia=new Promise(resolve=>{rejectDirect=resolve;});
        await page.route('**/*',async route=>{
          const url=new URL(route.request().url());
          if(url.origin==='https://preview.test'&&url.pathname==='/embed'){
            embedRequests.push(url.search);
            return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><button>Начать просмотр</button>'});
          }
          if(url.origin!==origin)return route.abort();
          if(url.pathname==='/failed.mp4'){
            await failedMedia;
            return route.fulfill({status:404});
          }
          if(url.pathname.startsWith('/api/'))return route.fulfill({json:[]});
          const file=path.resolve(root,url.pathname==='/'?'index.html':url.pathname.slice(1));
          if(file.startsWith(root+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
          return route.fulfill({status:404});
        });
        await page.goto(origin,{waitUntil:'domcontentloaded'});
        await page.waitForFunction(()=>typeof openWatchModal==='function'&&typeof KomiStreams==='object');
        await page.evaluate(async ({origin,provider})=>{
          const title={id:'501',title:'Проверка оболочки',komiDetailsLoaded:true,episodes:[
            {season:1,number:1,sources:{Legacy:provider+'?episode=1'}},
            {season:1,number:2,sources:{Legacy:provider+'?episode=2','Без рекламы · Тест':origin+'/failed.mp4'}}
          ]};
          animeList=[title];
          // Simulate an episode still in strict mode after its approved source
          // became unavailable. Consent itself goes through the rendered UI.
          setKomiAdFreeOnly(title.id,1,0,true);
          await openWatchModal(title.id,1,0,'Legacy',null,{skipStream:true});
        },{origin,provider});
        const wrapper=page.locator('#watchModalContent .player-wrapper');
        const shell=page.locator('#watchModalContent .komi-external-playback-frame');
        const notice=page.locator('#komiExternalPlaybackNotice');
        const embed=wrapper.locator('iframe');
        const accept=page.locator('#komiAllowUnverifiedSource');
        await accept.waitFor();
        assert.equal(await embed.count(),0);
        assert.equal(await shell.count(),0);
        assert.equal(await notice.count(),0);
        assert.equal(embedRequests.length,0);
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('komi_guest_watch_progress_v1')||'{}')['501']),undefined);

        const checkEmbed=async episode=>{
          await embed.waitFor();
          assert.equal(await embed.getAttribute('src'),provider+'?episode='+episode);
          assert.equal(await embed.getAttribute('aria-describedby'),'komiExternalPlaybackNotice');
          assert.match(await embed.getAttribute('sandbox'),/allow-scripts.*allow-presentation/);
          assert.equal(await embed.getAttribute('referrerpolicy'),'strict-origin-when-cross-origin');
          assert.equal(await shell.locator('iframe').count(),1);
          assert.equal(await shell.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(9, 9, 13)');
          assert.equal(await notice.getByText('Возможна реклама',{exact:true}).isVisible(),true);
          await page.frameLocator('#watchModalContent .player-wrapper iframe').getByRole('button',{name:'Начать просмотр'}).waitFor();
          const media=await embed.boundingBox();
          assert.ok(media.width <= width && Math.abs(media.width/media.height - 16/9)<.06, JSON.stringify(media));
          await page.waitForFunction(episode=>JSON.parse(localStorage.getItem('komi_guest_watch_progress_v1')||'{}')['501']?.episodeNumber===episode,episode);
        };

        await accept.click();
        await checkEmbed(1);
        assert.deepEqual(embedRequests,['?episode=1']);
        await page.locator('#komiNextEpisode').click();
        const video=wrapper.locator('video');
        await video.waitFor();
        assert.equal(await embed.count(),0);
        assert.equal(await shell.count(),0);
        assert.equal(await notice.count(),0);
        rejectDirect();
        const retryWithExternal=page.locator('#komiFallbackExternal');
        await retryWithExternal.waitFor();
        assert.equal(await embed.count(),0);
        assert.deepEqual(embedRequests,['?episode=1']);
        await retryWithExternal.click();
        await checkEmbed(2);
        assert.deepEqual(embedRequests,['?episode=1','?episode=2']);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});
