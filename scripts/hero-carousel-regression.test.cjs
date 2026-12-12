const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'home-discovery.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'home-discovery.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'app-main.js'), 'utf8');

test('only active discovery hero slide can be displayed', () => {
  assert.match(css, /\.komi-home-hero \.hero-slide\s*\{[^}]*display:none\s*;/);
  assert.match(css, /\.komi-home-hero \.hero-slide\.active\s*\{[^}]*display:flex\s*;/);
  assert.match(css, /\.komi-home-hero \.hero-dot:focus-visible/);
  assert.match(css, /\.komi-home-hero \.hero-slide\.active\{animation:none!important\}/);
});

test('discovery renders one visible slide and one selected indicator', () => {
  const scope = {};
  vm.runInNewContext(js, scope, {filename:'home-discovery.js'});
  const animeList = [1, 2, 3].map(id => ({
    id:String(id), title:'Аниме ' + id, poster:'https://example.com/' + id + '.jpg',
    shikiRating:8, year:2026, genres:['Фэнтези'], desc:'Описание', episodeCount:2
  }));
  const result = scope.KomiHomeDiscovery.render({
    animeList, currentSlideIndex:1, currentUser:null, progress:{},
    year:a=>String(a.year), artwork:a=>a.poster, describe:desc=>desc,
    type:()=> 'Сериал', renderCard:()=>'<div></div>',
    recommendations:()=>[], calendar:()=>'', years:()=>'', intro:()=>''
  });
  // Other home sections also contain aria-hidden and aria-pressed controls.
  // Assert only against the hero carousel, not the entire home page.
  const heroMarkup = result.match(/<section class="komi-home-hero"[\s\S]*?<\/section>/)?.[0] || '';
  assert.ok(heroMarkup, 'hero section rendered');
  // CSS classes are an unordered set: HD artwork adds its own layout class.
  const slides = [...heroMarkup.matchAll(/<article class="([^"]*\bhero-slide\b[^"]*)"[^>]*aria-hidden="(true|false)"/g)];
  assert.equal(slides.length, 3, 'only the three featured anime');
  assert.equal(slides.filter(([, classes]) => classes.split(/\s+/).includes('active')).length, 1);
  // The two SVG chevrons are also aria-hidden, so count slide articles only.
  assert.equal(slides.filter(([, classes, hidden]) => hidden === 'false' && classes.split(/\s+/).includes('active')).length, 1);
  assert.equal(slides.filter(([, , hidden]) => hidden === 'true').length, 2);
  assert.equal((heroMarkup.match(/class="hero-dot active"/g)||[]).length, 1);
  assert.equal((heroMarkup.match(/class="hero-dot(?: active)?"/g)||[]).length, 3);
  assert.equal((heroMarkup.match(/aria-pressed="true"/g)||[]).length, 1);
  assert.match(heroMarkup, /class="hero-dot active" aria-label="Показать слайд 2"/);
  assert.match(heroMarkup, /data-komi-onclick="changeSlide\(-1\)"/);
  assert.match(heroMarkup, /data-komi-onclick="changeSlide\(1\)"/);
  assert.match(heroMarkup, /data-komi-onclick="setSlide\(1\)"/);
  assert.match(heroMarkup, /data-komi-onclick="setSlide\(2\)"/);
  assert.match(heroMarkup, /<svg viewBox="0 0 24 24"/);
});

test('manual and automatic slide updates remain scoped to heroSlider', () => {
  const body = main.slice(main.indexOf('function startHeroAutoSlide()'),
    main.indexOf('function updateProfileCollectionSearch('));
  assert.match(body, /document\.getElementById\('heroSlider'\)/);
  assert.match(body, /slider\.querySelectorAll\('\.hero-slide'\)/);
  assert.match(body, /slide\.setAttribute\('aria-hidden', String\(!active\)\)/);
  assert.match(body, /dot\.setAttribute\('aria-pressed', String\(active\)\)/);
  assert.match(body, /!Number\.isInteger\(index\)/);
  assert.doesNotMatch(body, /document\.querySelectorAll\('\.hero-slide'\)/);
});

test('one low-priority next banner can warm while the catalog is pending without starting autoplay', () => {
  const fn = main.slice(main.indexOf('        function startHeroAutoSlide()'),
    main.indexOf('        function changeSlide('));
  const image = {complete:true}, slides = [{id:'first'},{id:'next'},{id:'third'}];
  const progress = {playState:'idle',pause(){this.playState='paused';},play(){this.playState='running';}};
  const slider = {isConnected:true,dataset:{},querySelectorAll:()=>slides,
    querySelector:selector=>selector.includes('hero-meter')?{animate:()=>progress}:image};
  const state = {pending:null,failed:new Set()};
  const warm = [], transitions = [];
  let clock=0,tick;
  const scope = {
    slideInterval:null,currentSlideIndex:0,komiHomeCatalogReady:false,komiHomeFeed:null,
    window:{KomiHeroArt:{isPaused:()=>false},KomiHeroDaily:{
      imageIsReal:img=>img===image,prepare:slide=>warm.push(slide.id)
    }},
    navigator:{connection:{saveData:false,effectiveType:'4g'}},
    document:{readyState:'complete',getElementById:()=>slider},
    performance:{now:()=>clock},heroTransitionState:()=>state,heroNextIndex:()=>1,
    requestHeroSlide:(...args)=>transitions.push(args),changeSlide(){},clearInterval(){},
    setInterval(fn){tick=fn;return 1;}
  };
  vm.runInNewContext(fn+'\nstartHeroAutoSlide();',scope);
  clock=999;tick();
  assert.deepEqual(warm,[]);
  clock=1000;scope.navigator.connection.saveData=true;tick();
  assert.deepEqual(warm,[],'respect data saver');
  scope.navigator.connection.saveData=false;
  clock=1100;tick();
  clock=4200;tick();
  assert.deepEqual(warm,['next'],'warm only the next slide and only once');
  assert.equal(progress.playState,'paused','catalog still gates autoplay');
  assert.deepEqual(transitions,[]);
  scope.komiHomeFeed={};
  tick();
  assert.equal(progress.playState,'running');
});
