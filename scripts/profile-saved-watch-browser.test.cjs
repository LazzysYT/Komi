'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let chromium;
try { ({ chromium } = require('playwright')); } catch {}
const origin = 'https://komi-saved-watch.test';
const root = path.resolve(__dirname, '..');
const uid = '11111111-1111-1111-1111-111111111111';
const id = '979797';

test('watched collection uses current cards; its play button and history open the current watch page',
  { skip: !chromium, timeout: 55000 }, async () => {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.KOMI_CHROME || undefined });
    try {
      for (const width of [1440, 768, 390, 375, 320]) {
        const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 768, reducedMotion: 'reduce' });
        page.setDefaultTimeout(5000);
        await page.route('**/*', route => {
          const url = new URL(route.request().url());
          if (url.origin === 'https://media.test')
            return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Provider fixture</title>' });
          if (url.origin !== origin || url.pathname.startsWith('/api/')) return route.abort();
          const file = path.join(root, ['/', '/profile'].includes(url.pathname) ? 'index.html' : url.pathname);
          return fs.existsSync(file) && fs.statSync(file).isFile() ? route.fulfill({ path: file }) : route.abort();
        });
        if (width === 320) {
          let releaseApp;
          const gate = new Promise(resolve => { releaseApp = resolve; });
          await page.route('**/app-main.js?*',async route => {await gate;await route.fallback();});
          try {
            await page.goto(origin + '/profile', {waitUntil:'commit'});
            const first = page.locator('#komiProfileFirstPaint h1');
            await first.waitFor({state:'visible'});
            assert.equal(await first.textContent(),'Твой уголок в KomiAnime');
            await first.evaluate(el => {window.firstProfileHeading=el;});
            assert.equal(await page.locator('#komiProfileFirstPaint [data-profile-guest-login]').isDisabled(),true);
          } finally {releaseApp();}
          await page.locator('#profile [data-profile-guest-login]:enabled').waitFor();
          assert.equal(await page.locator('#profile h1').evaluate(el=>el===window.firstProfileHeading),true);
        } else await page.goto(origin + '/profile', { waitUntil: 'load' });
        await page.evaluate(({ uid, id }) => {
          const anime = { id, shikimoriId: Number(id), title: 'Тайтл из просмотренных', originalTitle:'Original fixture title',
            poster: '/anime-artwork.svg', komiCardUpdatedAt: '2026-12-04T00:00:00Z',
            genres: ['Драма'], year: 2026, type: 'Сериал', shikiRating: 8.3, episodeCount: 3 };
          animeList = []; // Public catalog has not reached the saved title yet.
          currentUser = { username: 'qa_owner', authUserId: uid };
          komiSessionResolved = true;
          window.komiSignalPlaybackAccountReady?.();
          userProfiles.qa_owner = { displayName: 'QA owner' };
          aniCoinOwner = uid;
          aniCoinWallet = {balance:654321};
          userAnimeStatuses.qa_owner = { [id]: 'Просмотрено' };
          userCustomFolders.qa_owner = { 'На повтор': [id] };
          komiSavedCardsOwner = uid;
          komiSavedAnimeCards.set(id, anime);
          komiResumeReadyUid = uid;
          komiEpisodeProgress['qa_owner_' + id] = { season: 2, index: 1, time: 48, duration: 1400, updated: Date.now() };
          window.__watchLookups = 0;
          _supabase = {
            from(table) {
              if (table === 'anime_catalog') return {
                select() { return this; },
                eq(column, value) {
                  if (column !== 'shikimori_id' || value !== Number(id)) throw Error('Unexpected title query');
                  return this;
                },
                async single() {
                  ++window.__watchLookups;
                  return { data: { data: { ...anime, episodes: Array.from({ length: 3 }, (_, index) => ({
                    season: 2, number: index + 1, sources: { 'Озвучка QA': 'https://media.test/player?ep=' + (index + 1) }
                  })) } }, error: null };
                }
              };
              if (table === 'komi_watch_progress') return {
                async upsert() { return { error: null }; }
              };
              throw Error('Not mocked: ' + table);
            },
            async rpc() { return { data: null, error: null }; }
          };
          profileTargetUser = 'qa_owner';
          profilePageSection = 'anime';
          profileActiveTab = 'Просмотрено';
          render();
        }, { uid, id });
        const wallet = page.locator('[data-profile-balance]');
        assert.equal((await wallet.textContent()).replace(/\s/g,''),'654321');
        assert.equal(await wallet.evaluate(el=>el.scrollWidth<=el.closest('button').clientWidth),true);
        const list = page.locator('[data-komi-profile-card-grid]');
        const card = list.locator('.komi-catalog-card');
        assert.equal(await card.count(), 1);
        assert.equal(await list.locator('.komi-card-hover-ui').count(), 0);
        assert.equal(await card.locator('.komi-discovery-card').getAttribute('href'), '/anime/' + id);
        assert.equal(await page.getByRole('button', { name: /На повтор/ }).count(), 2, 'folder and its delete control remain');
        assert.equal(await page.getByRole('textbox', { name: 'Поиск в коллекции' }).isVisible(), true);
        const play = card.getByRole('button', { name: 'Смотреть: Тайтл из просмотренных', exact:true });
        if (width >= 768) {
          await card.hover();
          await play.click();
        } else {
          assert.equal(await play.evaluate(el=>el.classList.contains('komi-saved-card-play')),true);
          await play.tap();
        }

        const watch = page.locator('#watchModal.komi-watch-page.active');
        const frame = watch.locator('.komi-cinema-v7 .player-wrapper iframe');
        await frame.waitFor();
        await page.waitForFunction(() => getComputedStyle(document.getElementById('watchModal')).position === 'static');
        assert.equal(await page.locator('#mainContainer').isHidden(), true);
        assert.equal(new URL(await frame.getAttribute('src')).searchParams.get('ep'), '2');
        assert.equal(await page.evaluate(() => window.__watchLookups), 1, 'the saved card hydrates its own title');
        assert.equal(await watch.locator('.komi-player-heading h1').textContent(), 'Тайтл из просмотренных');
        await watch.locator('#komiNextEpisode').click();
        await page.waitForFunction(() => document.querySelector('#watchModal iframe')?.src.includes('?ep=3'));

        await page.evaluate(() => {
          closeWatchModal(true);
          profilePageSection = 'history';
          render();
        });
        const history = page.locator('[data-profile-resume][href*="episode=3"]');
        assert.equal(await history.count(), 1);
        await history.click();
        await frame.waitFor();
        assert.equal(new URL(await frame.getAttribute('src')).searchParams.get('ep'), '3');
        assert.equal(await page.evaluate(() => window.__watchLookups), 1);

        await page.evaluate(() => {
          closeWatchModal(true);
          profilePageSection = 'anime';
          profileActiveTab = 'Просмотрено';
          window.profileStatusWrite = new Promise((resolve,reject) => { window.finishProfileWrite=resolve; window.rejectProfileWrite=reject; });
          persistAuthenticatedStatus = () => window.profileStatusWrite;
          render();
        });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        const filter = page.getByRole('textbox',{name:'Поиск в коллекции'});
        await filter.fill('Original fixture');
        assert.equal(await card.count(),1);
        await card.locator('[data-profile-list-status]').selectOption('Смотрю');
        await page.getByRole('heading',{name:'По запросу ничего не найдено'}).waitFor();
        const watching = page.locator('.profile-stat-card').filter({hasText:'Смотрю'});
        assert.equal(await watching.locator('.stat-num').textContent(),'1');
        assert.equal(await page.evaluate(id=>userAnimeStatuses.qa_owner[id],id),'Просмотрено');
        await page.evaluate(()=>window.finishProfileWrite());
        await page.waitForFunction(id=>userAnimeStatuses.qa_owner[id]==='Смотрю',id);
        await watching.click();
        assert.equal(await card.locator('[data-profile-list-status]').inputValue(),'Смотрю');
        await page.evaluate(() => { persistAuthenticatedStatus = async () => { throw Error('fixture offline'); }; });
        await card.locator('[data-profile-list-status]').selectOption('Брошено');
        await page.getByText('Не удалось сохранить статус. fixture offline',{exact:true}).waitFor();
        assert.equal(await card.locator('[data-profile-list-status]').inputValue(),'Смотрю');

        await page.evaluate(({ id }) => {
          closeWatchModal(true);
          currentUser = { username: 'qa_other', authUserId: '22222222-2222-2222-2222-222222222222' };
          return openWatchModal(id);
        }, { id });
        assert.equal(await watch.count(), 0, 'a switched account cannot reuse the former owner\'s prefetched title');
        await page.close();
      }
    } finally { await browser.close(); }
  });
