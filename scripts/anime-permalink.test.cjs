const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const bridge = fs.readFileSync(path.join(root, 'anime-watch-bridge.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'app-main.js'), 'utf8');
const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function simulateBridge(hash = '', search = '', posterBroken = false, readyState = 'complete') {
  const redirects = [], writes = [], events = new Map(), posterEvents = new Map();
  const storage = new Map();
  const image = {
    complete: posterBroken, naturalWidth: 0, src:'https://example.org/broken.jpg',
    getAttribute(name) { return name === 'src' ? this.src : null; },
    addEventListener(name,fn) { posterEvents.set(name,fn); }
  };
  const backdrop = {src:image.src,getAttribute(){return this.src;}};
  const location = {
    hash, search, origin:'https://example.org',
    assign(url) { redirects.push(url); },
    replace(url) { redirects.push(url); }
  };
  const document = {
    readyState,
    addEventListener(name,fn){events.set(name,fn)},
    querySelector(selector) {
      if (selector === '.komi-title-backdrop img') return backdrop;
      assert.equal(selector, 'meta[name="komi-anime-id"]');
      return { content:'52991' };
    },
    getElementById(id) {
      return id === 'komiSeoPoster' ? image : {textContent:''};
    }
  };
  const ctx = {
    URL, URLSearchParams, location, document, window:{
      location, addEventListener(name,fn){events.set(name,fn)}
    },
    sessionStorage:{
      getItem(key){return storage.get(key)||null;},
      setItem(key,value){writes.push({key,value});storage.set(key,value)}
    }
  };
  vm.runInNewContext(bridge, ctx, {timeout:1000});
  return { redirects,writes,storage,location,events,image,backdrop,posterEvents };
}

test('SEO detail remains readable and does not open a player without request', () => {
  const run = simulateBridge();
  assert.deepEqual(run.redirects, []);
  assert.equal(run.storage.size, 0);
  assert.ok(run.events.has('hashchange'));
});

test('watch link uses temporary same-tab handoff and canonical player URL', () => {
  const run = simulateBridge('#player', '', false, 'loading');
  assert.deepEqual(run.redirects, ['/?anime=52991']);
  assert.equal(run.posterEvents.size, 0);
  assert.equal(run.storage.size, 0);
  assert.match(bridge, /window\.location\.replace\('\/\?' \+ destination\.toString\(\)\)/);
  assert.match(main, /sessionStorage\.getItem\('komi_watch_deeplink_v1'\)/);
  assert.match(main, /history\.replaceState\(null, '', '\/anime\/' \+ requested \+ \(query\.size \? '\?' \+ query\.toString\(\) : ''\) \+ '#player'\)/);
  assert.doesNotMatch(home, /href="\/\?anime=/);
});

test('clicking watch on an existing detail page via #player triggers handoff', () => {
  const run = simulateBridge();
  run.location.hash = '#player';
  run.events.get('hashchange')();
  assert.deepEqual(run.redirects, ['/?anime=52991']);
  assert.equal(run.storage.size, 0);
});

test('the ordinary episode click opens the watch entry with the selected season and episode', () => {
  const run = simulateBridge();
  let prevented = false;
  const link = {href:'https://example.org/anime/52991?season=2&episode=3#player'};
  run.events.get('click')({button:0,target:{closest:()=>link},preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.deepEqual(run.redirects,['https://example.org/anime/52991?season=2&episode=3&autoplay=1#player']);
});

test('broken SEO poster uses local SVG; no external executable error handler', () => {
  const run = simulateBridge('', '', true);
  assert.equal(run.image.src, '/anime-artwork.svg');
  assert.equal(run.backdrop.src, run.image.src);
  assert.ok(run.posterEvents.has('error'));
});

test('auth callbacks never point to the SEO-only /anime/:id route', () => {
  assert.doesNotMatch(main, /window\.location\.origin \+ window\.location\.pathname/);
  assert.ok(main.includes("redirectTo: 'https://komianime.online/'"));
  assert.ok(main.includes("emailRedirectTo: 'https://komianime.online/'"));
});

test('episode permalink preserves a validated episode with an optional valid season',()=>{
 assert.deepEqual(simulateBridge('#player','?season=2&episode=5').redirects,['/?anime=52991&season=2&episode=5']);
 assert.deepEqual(simulateBridge('#player','?episode=5').redirects,['/?anime=52991&episode=5']);
 assert.deepEqual(simulateBridge('#player','?season=bad&episode=5').redirects,['/?anime=52991&episode=5']);
 for (const season of ['0','-1','1.5','1000000'])
  assert.deepEqual(simulateBridge('#player','?season='+season+'&episode=5').redirects,['/?anime=52991&episode=5']);
 for (const episode of ['','0','-1','1.5','bad','1000000'])
  assert.deepEqual(simulateBridge('#player','?season=2&episode='+episode).redirects,['/?anime=52991']);
});
