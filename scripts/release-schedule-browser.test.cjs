'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const schedule = require('../api/schedule');
let chromium;
try { ({chromium} = require('playwright')); } catch {}

const site = 'https://komianime.online';
const root = path.resolve(__dirname, '..');
const supabaseSdk = process.env.KOMI_TEST_SUPABASE_SDK ||
  path.join(root,'node_modules','@supabase','supabase-js','dist','umd','supabase.js');
const now = new Date('2026-12-01T18:00:00Z');
const firstAiring = Date.parse('2026-12-01T20:30:00Z');
const secondAiring = Date.parse('2026-12-01T22:30:00Z');

function response(method) {
  const headers = {};
  const res = {setHeader(name, value) { headers[name] = value; }, end(body) { this.body = body; }};
  schedule({method}, res);
  return {body:res.body, status:res.statusCode, headers};
}

test('schedule serves a canonical page shell, HEAD and method checks', () => {
  const result = response('GET');
  assert.equal(result.status, 200);
  assert.match(result.body, /<link rel="canonical" href="https:\/\/komianime\.online\/schedule">/);
  assert.match(result.body, /<h1 id="komiScheduleTitle">Календарь серий<\/h1>/);
  assert.doesNotMatch(result.body, /komi-boot-real-hero/);
  assert.equal(response('HEAD').body, '');
  assert.equal(response('POST').status, 405);
  assert.equal(response('POST').headers.Allow, 'GET, HEAD');
});

test('schedule opens directly, filters by local day and retains known dates after an upstream failure', {skip:!chromium, timeout:45000}, async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.env.KOMI_CHROMIUM || undefined});
  const catalog = [
    {shikimori_id:41, data:{title:'Вечерний эфир'}},
    {shikimori_id:42, data:{title:'После полуночи', poster:'https://shikimori.io/uploads/poster/animes/42/aaa.jpeg'}},
    {shikimori_id:43, data:{title:'Доступная серия', poster:'https://shikimori.io/uploads/poster/animes/43/bbb.jpeg', syncStatus:'synced', episodeCount:12,
      lastEpisodeNumber:7, lastEpisodeSeason:2, lastEpisodeAddedAt:'2026-12-01T15:00:00Z'}}
  ];
  try {
    for (const width of [320,375,768,1440]) {
      const page = await browser.newPage({viewport:{width,height:900}, timezoneId:'Europe/Kyiv'});
      await page.clock.setFixedTime(now);
      let requests = 0;
      let emptyResponse = false;
      const posterRequests = [];
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname === 'wsrv.nl') {
          posterRequests.push('cdn:' + new URL(url.searchParams.get('url')).pathname);
          return route.fulfill({status:503});
        }
        if (url.hostname === 'shikimori.io') {
          posterRequests.push('direct:' + url.pathname);
          return route.fulfill({path:path.join(root,'anime-artwork.svg'),contentType:'image/svg+xml'});
        }
        if (url.hostname === 'graphql.anilist.co') {
          ++requests;
          if (requests === 2) return route.fulfill({status:503});
          const entries = (emptyResponse ? [] : [[41,firstAiring,9],[42,secondAiring,5]]).map(([id, at, episode]) =>
            ({airingAt:at / 1000, episode, media:{idMal:id, isAdult:false}}));
          return route.fulfill({json:{data:{Page:{pageInfo:{hasNextPage:false}, airingSchedules:entries}}}});
        }
        if (url.hostname.endsWith('.supabase.co')) {
          const first = url.pathname.endsWith('/komi_catalog_cards') && url.searchParams.get('shikimori_id') === 'gt.0';
          return route.fulfill({json:first ? catalog : []});
        }
        if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/@supabase/supabase-js@')) {
          return route.fulfill({path:supabaseSdk, contentType:'application/javascript'});
        }
        if (url.origin !== site) return route.abort();
        if (url.pathname === '/schedule') return route.fulfill({body:response('GET').body, contentType:'text/html'});
        const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
        if (fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({path:file});
        return route.abort();
      });
      await page.goto(site + '/schedule', {waitUntil:'domcontentloaded'});
      const shell = page.locator('.komi-schedule');
      const airings = shell.locator('[data-schedule-airings]');
      await airings.getByRole('link', {name:/Вечерний эфир/}).waitFor({timeout:10000});
      assert.equal(await airings.getByRole('link').count(), 1);
      assert.equal(await shell.getByRole('button', {name:/1 декабря/}).getAttribute('aria-pressed'), 'true');
      await shell.getByRole('button', {name:'Все дни'}).click();
      assert.equal(await airings.getByRole('link').count(), 2);
      assert.match(await airings.getByRole('link', {name:/После полуночи/}).innerText(), /00:30/);
      const secondPoster = airings.getByRole('link',{name:/После полуночи/}).locator('img');
      await page.waitForFunction(() => {
        const img = document.querySelector('[data-schedule-airings] [data-komi-anime-id="42"] img');
        return img?.src.startsWith('https://shikimori.io/') && img.naturalWidth > 0;
      });
      assert.equal(await secondPoster.getAttribute('data-komi-release-poster'),'');
      assert.deepEqual(posterRequests.filter(url=>url.endsWith('/42/aaa.jpeg')), [
        'cdn:/uploads/poster/animes/42/aaa.jpeg', 'direct:/uploads/poster/animes/42/aaa.jpeg'
      ]);
      const day = shell.getByRole('button', {name:/2 декабря/});
      await day.focus();
      await day.press('Enter');
      assert.equal(await day.getAttribute('aria-pressed'), 'true');
      assert.equal(await day.evaluate(button => button === document.activeElement), true);
      assert.equal(await airings.getByRole('link').count(), 1);
      assert.equal(await airings.getByRole('link').getAttribute('href'), '/anime/42');
      const recent = shell.getByRole('link', {name:/Доступная серия/});
      assert.equal(await recent.getAttribute('href'), '/anime/43?season=2&episode=7#player');
      const refresh = shell.getByRole('button', {name:'Обновить'});
      await page.waitForFunction(() => document.querySelector('[data-schedule-refresh]')?.getAttribute('aria-disabled') === 'false');
      await refresh.click();
      await shell.getByRole('status').filter({hasText:'Показаны сохранённые даты'}).waitFor();
      assert.equal(await airings.getByRole('link').count(), 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
      const emptyDay = shell.getByRole('button', {name:/3 декабря/});
      await emptyDay.click();
      assert.equal(await emptyDay.getAttribute('aria-pressed'), 'false');
      assert.equal(await day.getAttribute('aria-pressed'), 'true');
      assert.equal(await day.evaluate(button => button === document.activeElement), true);
      assert.equal(await airings.getByRole('link').count(), 1);
      assert.equal(await airings.getByRole('link').getAttribute('href'), '/anime/42');
      assert.equal(await shell.locator('[data-schedule-nearest]').isVisible(), false);
      await page.locator('.komi-journey-brand').click();
      await page.waitForURL(site + '/');
      const calendar = page.locator('#komiHomeUpcoming');
      const days = calendar.getByRole('group', {name:'День эфира'});
      await days.getByRole('button', {name:'Все',exact:true}).waitFor();
      assert.equal(await days.getByRole('button').count(),8);
      assert.equal(await days.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(17, 17, 22)');
      assert.equal(await days.getByRole('button',{name:/1 декабря/}).getAttribute('aria-pressed'),'true');
      assert.equal(await calendar.locator('.komi-home-release-card').count(),1);
      const empty = days.getByRole('button',{name:/3 декабря/});
      const beforeDayChange = requests;
      assert.ok(await empty.isDisabled(),'Days with no confirmed releases must not open an empty panel');
      assert.equal(await empty.getAttribute('aria-pressed'),'false');
      assert.equal(await calendar.locator('.komi-home-calendar-empty').count(),0);
      const second = days.getByRole('button',{name:/2 декабря/});
      await second.focus();
      await second.press('Enter');
      assert.equal(await second.getAttribute('aria-pressed'),'true');
      assert.equal(await second.evaluate(el=>el===document.activeElement),true);
      assert.equal(await calendar.locator('.komi-home-release-card').count(),1);
      assert.equal(await calendar.locator('.komi-home-release-card').getAttribute('href'),'/anime/42');
      assert.equal(requests,beforeDayChange,'Selecting a weekday uses the loaded dates');
      await days.getByRole('button',{name:'Все',exact:true}).click();
      assert.equal(await calendar.locator('.komi-home-release-card').count(),2);
      const fresh = page.locator('.komi-home-updated .komi-home-release-card[data-komi-anime-id="43"] img');
      await page.locator('.komi-home-updated .komi-home-release-card[data-komi-anime-id="43"]').scrollIntoViewIfNeeded();
      await page.waitForFunction(() => {
        const img = document.querySelector('.komi-home-updated .komi-home-release-card[data-komi-anime-id="43"] img');
        return img?.src.startsWith('https://shikimori.io/') && img.naturalWidth > 0;
      });
      assert.equal(await fresh.getAttribute('data-komi-lazy-src'),null);
      await page.goBack();
      await shell.getByRole('heading', {name:'Календарь серий'}).waitFor();
      emptyResponse=true;
      const emptyRefresh=page.waitForResponse(reply=>new URL(reply.url()).hostname==='graphql.anilist.co' && reply.ok());
      await shell.getByRole('button',{name:'Обновить'}).click();
      await emptyRefresh;
      await airings.getByRole('link').first().waitFor({state:'hidden'});
      await page.locator('.komi-journey-brand').click();
      await page.waitForURL(site + '/');
      // A week with no dates includes neither an empty filter bar nor the
      // large retry panel after a successful empty upstream response.
      const notice=page.locator('#komiHomeUpcoming.komi-home-calendar-notice');
      await notice.getByRole('status').filter({hasText:'Расписание ближайших серий обновляется автоматически'}).waitFor();
      assert.equal(await notice.getByRole('button').count(),0);
      assert.ok(await notice.evaluate(el=>el.getBoundingClientRect().height <= 48));
      await page.close();
    }
  } finally { await browser.close(); }
});
