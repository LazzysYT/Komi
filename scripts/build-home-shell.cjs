/* Keep the dormant hero template on the shared renderer and bundled seed.
 * Boot reorders these titles and installs the decoded daily artwork before
 * revealing it; the fixed template must never paint without that preparation. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {cachedPosterUrl, homePosterSource} = require('../poster-cache-client.js');
const root = path.join(__dirname, '..');
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
// Shared assets must advance together when a shell revision changes.
function syncAssetVersions(html) {
  function revision(name) {
    const tag = '<meta name="komi-' + name + '-revision" content="';
    const value = html.split(tag)[1]?.split('"')[0];
    if (!/^\d{8}-[\w-]+$/.test(value || '')) throw Error('Missing revision: ' + name);
    return value;
  }
  const shared = ['ui','profile','wallet','collection'].map(name => revision(name).slice(9)).join('-');
  const assets = {
    'app-main.js': revision('app') + '-' + shared,
    'komi-community.js': revision('ui'),
    'dynamic-ui-events.js': revision('ui')
  };
  return html.replace(/(src="\.\/)(app-main\.js|komi-community\.js|dynamic-ui-events\.js)\?v=[^"]+/g,
    (_,prefix,file) => prefix + file + '?v=' + assets[file]);
}

function staticCard(anime, core) {
  const id = String(anime.id ?? '');
  if (!/^[1-9][0-9]{0,14}$/.test(id)) return '';
  const name = escape(anime.title || anime.originalTitle || 'Без названия');
  const year = core.titleReleaseYear(anime), type = core.titleTypeLabel(anime);
  const episode = core.posterEpisodeLabel(anime,id,type);
  const facts = [year,type].map(value=>String(value ?? '').trim()).filter(Boolean).join(' · ');
  const metadata = escape(facts);
  const score = Number(anime.shikiRating);
  const rating = Number.isFinite(score) && score > 0 && score <= 10 ? score.toFixed(1) : '';
  const source = homePosterSource(anime,{catalog:true});
  const missingPoster = source.preferred === '/anime-artwork.svg';
  return '<article class="komi-editorial-card komi-poster-card" data-komi-anime-id="'+id+'"'+
    (core.catalogListingWatchable(anime,id) ? ' data-komi-card-watch="link"' : '')+'>'+
    '<div class="komi-poster-card-body"><a class="komi-discovery-card komi-seo-card" href="/anime/'+id+
    '" aria-label="'+[name,metadata].filter(Boolean).join(' · ')+'"><span class="komi-discovery-poster">'+
    '<img src="'+escape(source.preferred)+'" width="240" height="360" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-komi-catalog-poster'+
    (source.direct ? ' data-poster-direct="'+escape(source.direct)+'"' : '')+
    (source.original ? ' data-poster-original="'+escape(source.original)+'"' : '')+
    (source.alternates.length ? ' data-poster-alternates="'+escape(JSON.stringify(source.alternates))+'"' : '')+
    (missingPoster ? ' data-komi-poster-state="fallback" aria-label="Постер недоступен"' : '')+'>'+
    (episode ? '<span class="stream-episodes">'+escape(episode)+'</span>' : '')+
    (rating ? '<span class="komi-discovery-rating" aria-hidden="true">★ '+rating+'</span>' : '')+
    '</span><span class="komi-discovery-copy"><strong>'+name+'</strong> <small>'+metadata+'</small></span></a>'+
    '<div class="komi-poster-actions"><div class="komi-poster-overlay" data-komi-card-panel></div></div></div></article>';
}
function buildHomeShell() {
  const scope = {URL, Date}; scope.window = scope;
  vm.createContext(scope);
  for (const file of ['anime-description.js','poster-cache-client.js','player-core.js','komi-home-snapshot.js','komi-home-seed.js','komi-genre-moods.js','home-release-shelves.js','home-discovery.js'])
    vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),scope,{filename:file});
  const markup = scope.KomiHomeDiscovery.render({
    animeList:scope.KomiHomeSeed, currentUser:null, currentSlideIndex:0,
    staticPublic:true,
    // The bundled catalog is a dated snapshot, not a source of live release times.
    // Use its timestamp for reproducible year/ranking selection; current episodes
    // and confirmed air dates are fetched by the application after startup.
    now:Math.max(...scope.KomiHomeSeed.map(a=>Date.parse(a.komiCardUpdatedAt)||0)),
    scheduleAnimeList:[],
    year:a=>String(a.year || '').match(/(?:19|20)\d{2}/)?.[0] || '',
    type:scope.KomiPlayerCore.titleTypeLabel,
    // Match animeArtwork's home-sized poster path. Dedicated landscape banners
    // are selected by the shared hero renderer and remain native/high priority.
    artwork:a=>cachedPosterUrl(String(a.banner || a.poster || '/anime-artwork.svg')
      .replace(/(https:\/\/shikimori\.(?:io|one)\/system\/animes\/)preview(\/[1-9]\d*\.jpe?g(?:\?\d+)?)/i,'$1original$2'),768),
    renderCard:a=>staticCard(a,scope.KomiPlayerCore), genres:()=>scope.KomiGenreMoods.pills()
  });
  const hero = markup.match(/<section class="komi-home-hero"[\s\S]*?<\/section>/)?.[0];
  if (!hero) throw new Error('Rendered first-paint hero missing');
  if ((hero.match(/fetchpriority="high"/g) || []).length !== 1 ||
      !hero.includes('class="komi-hub-description line-clamp-3"') ||
      !hero.includes('class="komi-hero-meter"')) {
    throw new Error('First-paint Hero must reserve the same description and carousel geometry with one priority image');
  }
  const dailyIds = require('../komi-home-boot.js').lineup(scope.KomiHomeSeed).map(item=>String(item.id));
  const templateIds = [...hero.matchAll(/data-komi-anime-id="([0-9]+)"/g)].map(match=>match[1]);
  if (dailyIds.length !== 5 || templateIds.length !== 5 ||
      dailyIds.some(id=>!templateIds.includes(id)))
    throw new Error('First-paint template must contain all five daily titles');
  const file = path.join(root,'index.html'), html = fs.readFileSync(file,'utf8');
  const marker = /(<template class="komi-boot-real-hero">)[\s\S]*?(<\/template>)/;
  if (!marker.test(html)) throw new Error('Dormant hero template marker missing');
  let next = syncAssetVersions(html).replace(marker, (_match,start,end)=>start+hero+end);
  const section = id => markup.match(new RegExp('<section\\b[^>]*\\bid="'+id+'"[^>]*>[\\s\\S]*?<\\/section>'))?.[0] || '';
  const recent = scope.KomiHomeReleases.renderRecent({reserveRecent:true});
  const filters = section('komiHomeFilters');
  const recommendations = section('home-recommendations');
  const currentYear = section('home-current-year');
  const calendar = section('komiHomeUpcoming');
  if (!filters || !recommendations || !currentYear) throw Error('Missing generated public storefront section');
  const ids = [recommendations,currentYear].flatMap(part=>[...part.matchAll(/data-komi-anime-id="([0-9]+)"/g)].map(m=>m[1]));
  if (new Set(ids).size !== ids.length) throw Error('Duplicate anime in static shelves');
  const staticMarkup = [filters,recent,recommendations,currentYear,calendar].filter(Boolean).join('\n            ');
  const staticMarker = /(<!-- komi-static-public-shelves -->)[\s\S]*?(<!-- \/komi-static-public-shelves -->)/;
  if (staticMarker.test(next)) next = next.replace(staticMarker,(_m,start,end)=>start+'\n            '+staticMarkup+'\n            '+end);
  else {
    const old = /<section class="komi-home-shelf komi-feature-section komi-home-popular" aria-labelledby="komiStaticRecommendationsTitle">[\s\S]*?<\/section>/;
    if (!old.test(next)) throw Error('Missing static storefront marker');
    next = next.replace(old,()=> '<!-- komi-static-public-shelves -->\n            '+staticMarkup+'\n            <!-- /komi-static-public-shelves -->');
  }
  // One genre order and one local fallback per genre, before and after hydration.
  const moods = scope.KomiGenreMoods.render({navigation:true,deferImages:true});
  const moodGrid = moods.match(/<div class="komi-moods-grid">[\s\S]*?<\/div>/)?.[0];
  if (!moodGrid) throw Error('Missing genre artwork');
  next = next.replace(/<div class="komi-moods-grid">[\s\S]*?<\/div>/,()=>moodGrid);
  const spotlight = scope.KomiHomeSeed.find(a=>String(a.id)==='52991' && a.komiFullDescription === true);
  const spotlightMarker = /(<div class="komi-seo-spotlight-facts"[\s\S]*?<\/div>\s*)<p(?: class="komi-static-hero-description line-clamp-3")?>[\s\S]*?<\/p>/;
  if (!spotlight || !spotlightMarker.test(next)) throw Error('Missing complete static spotlight');
  next = next.replace(spotlightMarker,(_m,start)=>start+'<p class="komi-static-hero-description line-clamp-3">'+escape(scope.KomiDescription.clean(spotlight.desc))+'</p>');
  if (html.includes('<!-- komi-profile-first-paint -->')) {
    scope.document = {addEventListener() {}};
    vm.runInContext(fs.readFileSync(path.join(root,'profile-premium.js'),'utf8'),scope,{filename:'profile-premium.js'});
    const guest = scope.KomiProfileUI.guest()
      .replace('id="profile"', 'id="komiProfileFirstPaint"')
      .replace('data-profile-guest-login>', 'data-profile-guest-login disabled>');
    const guestMarker = /(<!-- komi-profile-first-paint -->)[\s\S]*?(<!-- \/komi-profile-first-paint -->)/;
    if (!guestMarker.test(next)) throw new Error('Profile first-paint section marker missing');
    const newline = html.includes('\r\n') ? '\r\n' : '\n';
    next = next.replace(guestMarker, (_match,start,end)=>start+newline+'            '+guest+newline+'            '+end);
  }
  if (process.argv.includes('--check')) {
    if (next.replaceAll('\r\n','\n') !== html.replaceAll('\r\n','\n'))
      throw new Error('First-paint markup is stale: run node scripts/build-home-shell.cjs');
  } else fs.writeFileSync(file,next);
  console.log('PASS dormant hero template matches public storefront renderer');
}
if (require.main === module) buildHomeShell();
module.exports = {buildHomeShell,staticCard};
