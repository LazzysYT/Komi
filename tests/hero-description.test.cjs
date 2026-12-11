'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
const description = require('../anime-description.js');
const read = file => fs.readFileSync(path.join(root,file),'utf8');

test('paired and self-contained Shikimori references keep their supplied labels and punctuation', () => {
  assert.equal(description.clean('[character=186854]Химмелем[/character] , Хайтером и Айзеном.'),
    'Химмелем, Хайтером и Айзеном.');
  assert.equal(description.clean('Император [character=68537 яхве] встречает [character=5]Ичиго[/character].'),
    'Император яхве встречает Ичиго.');
  assert.equal(description.clean('В эпицентре оказывается [character=5 ичиго-куросаки]. Ему предстоит бой.'),
    'В эпицентре оказывается ичиго-куросаки. Ему предстоит бой.');
  assert.equal(description.clean('Имя [character=5]'), 'Имя', 'a numeric ID never invents a name');
  assert.equal(description.synopsis('60636',
    '[character=68537 яхве] встретил [character=5 ичиго-куросаки]ичиго-куросаки[/character] .'),
    'Яхве встретил Ичиго Куросаки.');
});

test('plain text removes incomplete tags and URLs, decodes entities, and never returns executable markup', () => {
  assert.equal(description.clean('[b]Tom &amp; Jerry[/b] <em>возвращаются</em> [character=1]Рем[/c'),
    'Tom & Jerry возвращаются Рем');
  assert.equal(description.clean('&laquo;Текст&#33;&raquo;&nbsp; &#x1F31F;'), '«Текст!» 🌟');
  assert.equal(description.clean('<script>alert(1)</script><style>body{display:none}</style><b>Рем</b> https://example.org'), 'Рем');
  assert.equal(description.clean('Текст <img src=x onerror=alert(1)> &lt;script&gt;alert(2)&lt;/script&gt;'), 'Текст');
});

test('excerpts end on a whole word with one ellipsis and preserve complete short descriptions', () => {
  assert.equal(description.excerpt('Одно длинноеслово затем ещё.', 12), 'Одно…');
  assert.equal(description.excerpt('Одно слово затем', 11), 'Одно слово…');
  assert.equal(description.excerpt('Короткое описание.'), 'Короткое описание.');
  assert.equal(description.excerpt('Аниме'), '');
  assert.equal(description.excerpt('anime'), '');
  assert.equal(description.excerpt('Н'.repeat(400)), '…');
});

function storefront() {
  const scope = {URL,Date}; scope.window = scope; vm.createContext(scope);
  for (const file of ['anime-description.js','komi-home-snapshot.js','komi-home-seed.js','home-discovery.js'])
    vm.runInContext(read(file),scope,{filename:file});
  const context = {animeList:scope.KomiHomeSeed,currentUser:null,currentSlideIndex:0,
    year:a=>String(a.year), type:a=>a.type, artwork:a=>a.banner || a.poster,
    renderCard:()=>'',genres:()=>''};
  return {scope,html:scope.KomiHomeDiscovery.render(context)};
}

test('the actual first-paint seed renders five full cleaned synopses and separate metadata badges', () => {
  const {scope,html} = storefront();
  const hero = html.match(/<section class="komi-home-hero"[\s\S]*?<\/section>/)[0];
  const slides = hero.match(/<article\b[\s\S]*?<\/article>/g).filter(slide=>slide.includes('data-komi-anime-id='));
  const featured = scope.KomiHomeSnapshot.featured(scope.KomiHomeSeed,a=>a.year);
  assert.equal(slides.length,5);
  slides.forEach((slide,i) => {
    const text = slide.match(/<p class="komi-hub-description line-clamp-3"[^>]*>(.*?)<\/p>/)[1];
    const expected = description.hero(featured[i].id, featured[i].desc,{live:true});
    const escaped = expected.replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    assert.equal(featured[i].komiFullDescription,true);
    assert.equal(text,escaped);
    assert.ok(expected.length > 600,'the full seed synopsis replaces the old 600-character excerpt');
    assert.match(expected,/[.!?…]$/);
    assert.doesNotMatch(text,/\[(?:\/?character|\/?c)| \./);
    assert.match(slide,/<div class="hero-meta"><span>★ \d+\.\d{2}<\/span> <span>2026 · (?:TV|ONA)(?: · (?:Анонс|Выходит|Вышел))?(?: · [1-9]\d* сер\.)?<\/span>(?: <span>(?:0|6|12|16|18)\+<\/span>)?<\/div>/);
  });
  assert.doesNotMatch(hero,/data-komi-promo=/);
  assert.match(hero,/class="hero-dot active" aria-label="Показать слайд 1"/);
});

test('hero content is escaped once after cleaning, and missing metadata adds no empty badges', () => {
  const {scope} = storefront();
  // Isolate the renderer's optional metadata from featured-selection rules.
  scope.KomiHomeSnapshot = {featured:items=>items};
  const html = scope.KomiHomeDiscovery.render({animeList:[{id:'1',title:'Title',year:'',shikiRating:9,
    poster:'https://example.org/1.jpg',desc:'[b]Tom &amp; Jerry[/b] «История».',episodeCount:0}],
    currentUser:null,currentSlideIndex:0,year:()=>'',type:()=>'',artwork:a=>a.poster,renderCard:()=>'',genres:()=>''});
  assert.match(html,/<p class="komi-hub-description line-clamp-3">Tom &amp; Jerry «История»\.<\/p>/);
  assert.match(html,/<div class="hero-meta"><span>★ 9\.00<\/span><\/div>/);
  assert.doesNotMatch(html,/Tom &amp;amp;/);
});

test('live public metadata preserves the entire synopsis for featured titles', async () => {
  const value = '[character=5 ичиго-куросаки] возвращается. ' + 'Полное описание продолжается. '.repeat(40) + 'Последнее предложение синопсиса.';
  const query = {select:()=>query,eq:()=>query,abortSignal:()=>query,
    maybeSingle:async()=>({data:{description:value},error:null})};
  const scope = vm.createContext({window:{KomiDescription:description},_supabase:{from:()=>query},
    AbortController,setTimeout:()=>1,clearTimeout:()=>{}});
  const app = read('app-main.js');
  vm.runInContext(app.slice(app.indexOf('window.komiFetchHeroMetadata ='),app.indexOf('function startHeroAutoSlide()')),scope);
  const item = await scope.window.komiFetchHeroMetadata('60636');
  assert.equal(item.description,description.clean(value).replace('ичиго-куросаки','Ичиго Куросаки'));
  assert.match(item.description,/^Ичиго Куросаки/);
  assert.match(item.description,/Последнее предложение синопсиса\.$/);
  assert.ok(item.description.length > 850);
  assert.equal(description.hero('60636','Аниме',{live:true}),description.hero('60636',''));
  const other = await scope.window.komiFetchHeroMetadata('777');
  assert.equal(other.description,description.clean(value));
  assert.ok(other.description.length > description.HERO_LIMIT);
});

test('film, TV and ONA labels share the same delimited facts line',()=>{
 const {scope}=storefront();
 scope.KomiHomeSnapshot={featured:items=>items};
 const types=['movie','tv','ona'];
 const html=scope.KomiHomeDiscovery.render({animeList:types.map((type,i)=>({
   id:String(i+1),year:2026,type,title:type,poster:'https://example.org/p.jpg',shikiRating:8
 })),year:a=>a.year,type:a=>a.type,artwork:a=>a.poster,playable:()=>true,renderCard:()=>'',genres:()=>''});
 for(const label of ['Фильм','TV','ONA']) assert.ok(html.includes('<span>2026 · '+label+'</span>'));
});
