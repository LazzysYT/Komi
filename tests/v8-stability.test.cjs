'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app-main.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const boot = fs.readFileSync(path.join(root, 'komi-home-boot.js'), 'utf8');
new vm.Script(app);
new vm.Script(boot);
for (const id of ['komiTopNotifBadge', 'komiFriendsMyTab', 'notifDropdown']) {
  assert.match(html, new RegExp('id="' + id + '"[^>]*hidden'));
}
const revision=html.match(/<meta name="komi-ui-revision" content="([^"]+)"/)?.[1];
assert.match(revision,/^\d{8}-[\w-]+$/);
const profileRevision=html.match(/<meta name="komi-profile-revision" content="([^"]+)"/)?.[1];
assert.match(profileRevision,/^\d{8}-profile-[\w-]+$/);
const collectionRevision=html.match(/<meta name="komi-collection-revision" content="([^"]+)"/)?.[1];
assert.match(collectionRevision,/^\d{8}-collection-[\w-]+$/);
const walletRevision=html.match(/<meta name="komi-wallet-revision" content="([^"]+)"/ )?.[1];
assert.match(walletRevision,/^\d{8}-wallet-[\w-]+$/);
const appVersion = html.match(/app-main\.js\?v=([^"]+)/)?.[1];
const sharedVersions = [revision,profileRevision,walletRevision,collectionRevision].map(value=>value.replace(/^\d{8}-/,'')).join('-');
assert.match(appVersion,/^\d{8}-[\w-]+$/);
assert.ok(appVersion.slice(8).endsWith('-'+sharedVersions), 'The app cache key retains all shared revisions');
assert.equal(html.match(/anicoin\.js\?v=([^"]+)/)?.[1],walletRevision);
assert.equal(html.match(/profile-premium\.js\?v=([^"]+)/)?.[1],profileRevision);
assert.equal(html.match(/profile-studio\.css\?v=([^"]+)/)?.[1],profileRevision);
assert.equal(html.match(/komi-community\.js\?v=([^"]+)/)?.[1],revision);
assert.equal(html.match(/dynamic-ui-events\.js\?v=([^"]+)/)?.[1],revision);
assert.match(html, /komi-home-boot\.js\?v=\d{8}[-\w]+/);
const staticCards=html.match(/class="komi-discovery-card komi-seo-card"/g) || [];
assert.ok(staticCards.length>0&&staticCards.length<=12);
assert.doesNotMatch(html, /Добавить \/ Редактировать аниме/);
assert.match(boot, /setTimeout\(finish, 5000\)/);
assert.match(app, /limit\(pageSize\)\.abortSignal\(controller.signal\)/);
assert.match(app, /nextId <= lastId/);
assert.match(app, /clearTimeout\(requestTimer\)/);
assert.match(app, /friendsMyTab\.hidden = !authenticated/);
assert.match(app, /dropdown\.hidden = !open/);
assert.match(app, /if \(!document\.getElementById\('notifDropdown'\)\?\.hidden\) setNotificationsOpen\(false\)/);
const randomStart = app.indexOf('function randomAnimeWithAnimation()');
const randomEnd = app.indexOf('\n            playSound();', randomStart);
assert.ok(randomStart >= 0 && randomEnd > randomStart);
const emptyBranch = app.slice(randomStart, randomEnd) + '\n}';
function testEmpty(failed, complete, pending) {
  let calls = 0;
  const classes = new Set(['is-loading']);
  const modalClasses = new Set();
  const retry = {hidden:true}, img = {style:{opacity:'0'}}, title = {};
  const map = {
    rouletteImage: img, rouletteTitle: title, rouletteRetry: retry,
    rouletteContainer: {classList: {remove: k => classes.delete(k)}},
    randomRouletteModal: {classList:{add:k => modalClasses.add(k)}},
    komiRouletteMood: {value:'all'}
  };
  const ctx = vm.createContext({
    document:{getElementById:k=>map[k]},
    animeList:[], komiRandomPlayableAnime:()=>[], komiRouletteRun:0,
    komiHomeFeedMode:false, komiCatalogSearchReady:complete, komiStartCatalogFromHomeFeed:null,
    catalogInitialLoadComplete:complete, catalogInitialLoadFailed:failed,
    komiCatalogLoadPending:pending, loadDataFromCloud:()=>{calls++;},
    setTimeout:()=>{throw Error('Empty roulette must not schedule auto-close');}
  });
  vm.runInContext(emptyBranch + '\nrandomAnimeWithAnimation();', ctx);
  assert.equal(retry.hidden,false);
  assert.equal(img.style.opacity,'1');
  assert.equal(classes.has('is-loading'),false);
  assert.equal(modalClasses.has('active'),true);
  assert.equal(calls, !complete && !pending ? 1 : 0);
  assert.match(title.textContent, failed&&!complete ? /Не удалось/ : complete ? /Пока нет/ : /загружается/);
}
testEmpty(false,false,false);
testEmpty(false,false,true);
testEmpty(true,false,false);
testEmpty(false,true,false);
const hero = fs.readFileSync(path.join(root, 'hero-hd-art.js'), 'utf8');
const community = fs.readFileSync(path.join(root, 'komi-community.js'), 'utf8');
new vm.Script(hero);
new vm.Script(community);
assert.match(hero, /setTimeout\(\(\) => controller.abort\(\), 6000\)/);
assert.match(hero, /signal: controller.signal/);
assert.match(hero, /retryAfter.set\(id, Date.now\(\) \+ 60000\)/);
assert.match(hero, /if \(!stillActive\(\)\) return/);
assert.doesNotMatch(html, /<script[^>]+src="[^"]*komi-(?:import|wrapped)\.js/);
assert.match(community, /featureScripts.has\(name\)/);
assert.match(community, /button.isConnected&&owner\(\)===uid/);
assert.match(community, /featureButton\('Импорт списков','KomiImport'/);
assert.match(community, /featureButton\('Anime Wrapped','KomiWrapped'/);
console.log('V8 stability checks passed (syntax, guest markup, static SEO, timeout and empty roulette).');

assert.match(app, /if \(!rows.length\) \{\s*catalogRefreshSince = until;\s*return;/);
assert.match(app, /nextId <= lastUpdatedId/);
assert.match(app, /document.hidden \|\| navigator.onLine === false \|\| !catalogInitialLoadComplete/);
assert.equal((html.match(/rel="preconnect" href="https:\/\/wsrv\.nl"/g)||[]).length,1);

assert.doesNotMatch(app,/komiCalendarSection|function komiReleaseCalendar/);
assert.match(app,/KomiHomeReleases.updateUpcoming\(/);
assert.match(app,/data-komi-lazy-src/);
const snapshot = require('../komi-home-snapshot.js');
const cards = Array.from({length:1000},(_,i)=>({id:String(i+1),title:'Anime '+i,poster:'https://example.test/'+i+'.jpg',year:String(2000+i%27),type:i%2?'Фильм':'Сериал',shikiRating:7+(i%30)/10,episodeCount:12,lastEpisodeAddedAt:'2026-11-22T00:00:00Z'}));
let yearCalls=0,typeCalls=0;
const sample=snapshot.sample(cards,a=>{yearCalls++;return a.year},a=>{typeCalls++;return a.type},Date.parse('2026-11-24'));
assert.ok(sample.length>=48 && sample.length<=150);
assert.equal(new Set(sample.map(a=>a.id)).size,sample.length);
assert.ok(yearCalls<=cards.length*2,'Snapshot year normalization must remain linear');
assert.equal(typeCalls,cards.length);

const compact=fs.readFileSync(path.join(root,'komi-watch-compact-v6.js'),'utf8');
new vm.Script(compact);
assert.ok(compact.indexOf('actions.append(more)')<compact.indexOf('const leftovers ='));
assert.match(compact,/el.contains\(menu\)/);
assert.doesNotMatch(compact,/menu.append\(recovery\)/);
assert.equal(JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8')).outputDirectory,'.');

assert.match(html,/komi-watch-compact-v6\.css[^"]*" media="print" data-komi-deferred-style="watch"/);
assert.match(app,/if \(watchStyle\) watchStyle.media='all'/);
assert.match(compact,/if \(drawer && lights\) \{[\s\S]*?komi-episodes-collapsed[\s\S]*?drawer\.click\(\)/,
  'Cinema must reuse the native episode drawer action instead of replacing sidebar state');
assert.doesNotMatch(compact,/actions\.append\(drawer\)/,'No second visible theater control');
assert.match(compact,/drawer\?\.remove\(\)/);

// Real sort implementation, executed against a deterministic 1,000-card fixture.
const sortStart=app.indexOf('function komiSortCatalogByYear(');
const sortEnd=app.indexOf('function komiCatalogFiltered()',sortStart);
let sortYearCalls=0;
const sortContext=vm.createContext({komiAnimeYear:a=>{sortYearCalls++;return a.year}});
vm.runInContext(app.slice(sortStart,sortEnd),sortContext);
const oldSort=[...cards].sort((a,b)=>Number(b.year)-Number(a.year)||Number(b.shikiRating)-Number(a.shikiRating));
assert.equal(JSON.stringify(sortContext.komiSortCatalogByYear(cards).map(a=>a.id)),JSON.stringify(oldSort.map(a=>a.id)));
assert.equal(sortYearCalls,cards.length);
assert.equal(JSON.stringify(sortContext.komiSortCatalogByYear(cards,true).map(a=>a.id)),JSON.stringify([...cards].sort((a,b)=>Number(b.year)-Number(a.year)||Number(b.id)-Number(a.id)).map(a=>a.id)));
