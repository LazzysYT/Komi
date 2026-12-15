/* Build-only: omit positively identified feature rules from the public home's
 * first stylesheet. This is an explicit ownership list, not a DOM/usage purge.
 * Full CSS remains intact and is applied in its original cascade position.
 * Direct catalog/shop/partners/profile entries promote that full stylesheet in
 * komi-home-boot.js; watch has its own early overlay guard and compact sheet.
 * Keep those entry paths when adding a new feature family here. */
'use strict';
const fs=require('node:fs'),path=require('node:path');
const ancestors='(?:(?:(?:html|body)(?:[.#][\\w-]+)*|\\.komi-media-hub|#mainContainer)\\s+)*';
const descendantScope=new RegExp('^'+ancestors+
  '(?:#watchModal|#authModal|#shop|#profile|#watchPartyModal|#randomRouletteModal|'+
  '\\.komi-profile-v2|\\.komi-shop-v3|\\.watch-cinema-layout)(?:[.#][\\w-]+)*(?:\\s+|>)');
// Checked against the home renderer, header/community renderers and each owner:
// app-main profile/admin/partners; player and episode UI; mobile-bottom-sheets;
// AniCoin storefront/preview; Premium checkout. Shared komi-store-* cosmetics,
// badges, generic cards/buttons, navigation and search deliberately stay out.
const featurePrefixes=Object.freeze([
  'profile-','komi-profile-',
  'watch-','komi-watch-','player-','players-','komi-player-',
  'crunchy-','ep-crunchy-','episode-','komi-episode-','anime-screenshots-',
  'komi-mobile-sheet-',
  'sv3-','komi-shop-','komi-coin-','anicoin-','komi-checkout-',
  'admin-','komi-partner-','komi-partners-'
]);
const featureScope=new RegExp('^'+ancestors+'\\.(?:'+featurePrefixes.join('|')+')'+
  '[\\w-]+(?=[.#:\\[\\s>]|$)');
// Preserve the feature containers themselves, including their hidden/open
// states and backdrop rules. Only their positively scoped contents may defer.
const featureRoots=Object.freeze([
  'profile-container','komi-profile-v2','watch-cinema-layout',
  'komi-mobile-sheet-layer','komi-checkout-overlay','komi-shop-dialog',
  'komi-shop-gift-dialog','sv3-promo-dialog','anicoin-shop',
  'komi-shop-v3','komi-shop-v4'
]);
const featureRoot=new RegExp('^'+ancestors+'\\.(?:'+featureRoots.join('|')+')'+
  '(?:(?:[.#][\\w-]+)|(?:\\[[^\\]]*\\])|(?:::[\\w-]+)|(?::[\\w-]+(?:\\([^()]*\\))?))*$');
function keepsHiddenState(rule){
  let hidden=rule.selectors.some(selector=>/\[\s*hidden(?:\s|=|\])/i.test(selector));
  rule.walkDecls(declaration=>{
    const property=declaration.prop.toLowerCase(),value=declaration.value.trim().toLowerCase();
    if((property==='display'&&value==='none')||
       (property==='visibility'&&/^(?:hidden|collapse)$/.test(value))||
       (property==='content-visibility'&&value==='hidden')||
       (property==='opacity'&&/^0(?:\.0+)?%?$/.test(value)))hidden=true;
  });
  return hidden;
}
function isFeatureRule(rule){
  for(let parent=rule.parent;parent;parent=parent.parent)
    if(parent.type==='atrule'&&/keyframes/i.test(parent.name))return false;
  if(!rule.selectors.length||keepsHiddenState(rule))return false;
  return rule.selectors.every(selector=>{
    const s=selector.trim();
    // Home 'Свежие серии' cards share the episode status marker.
    if (/\.komi-episode-status-card\b/.test(s)) return false;
    // Every comma-list branch must have a positive feature owner. Reject
    // sibling combinators, escaped tokens, root-only and uncertain selectors.
    return !/[+~\\]/.test(s)&&!featureRoot.test(s)&&
      (descendantScope.test(s)||featureScope.test(s));
  });
}
// Retired layouts have no elements in the current SSR or client markup.
const legacyLayout = /\.komi-(?:catalog-v[45]|side-nav|icon-rail|header-left)\b/;
function trimInitialSelectors(root) {
  root.walkRules(rule=>{
    if (!legacyLayout.test(rule.selector)) return;
    const live = rule.selectors.filter(s=>!legacyLayout.test(s) || /:(?:not|is|where|has)\(/.test(s));
    if(live.length) rule.selectors=live;
    else rule.remove();
  });
}
function makeCritical(css,postcss){
  const root=postcss.parse(css);
  trimInitialSelectors(root);
  root.walkRules(rule=>{
    if(isFeatureRule(rule)) return rule.remove();
    // The catalog gets its own critical sheet. Keep all shared poster and
    // toolbar styles, deferring only descendants of its results grid.
    if(rule.selectors.every(s=>/#komiCatalogGrid\b|#catalog\.komi-catalog-v6\s/.test(s) && !/:(?:not|has|is|where)\(/.test(s)) && !keepsHiddenState(rule)) rule.remove();
  });
  // Do not remove at-rules: layer ordering and declarations must survive.
  return root.toString();
}
// Catalog SSR has no mounted hero, player, shop or profile. Preserve the
// masthead, toolbar, cards and bottom navigation until the full styles load.
const catalogSelector = /(?:#(?:komi(?:Masthead|JourneyAccount|SearchTrigger|SearchPanel|MobileSheet|QuickAccess|Catalog[\w-]+)|searchInput|searchDropdown|catalog)\b|\.(?:komi-(?:language-switch|poster[\w-]*|catalog[\w-]*|search[\w-]*|discovery[\w-]*|card[\w-]*|editorial-card|motion-card|filter-pill|bottom-nav|hub-overlay|hub-brand|hub-tools|hub-catalog-toolbar|hub-main|icon-rail|side-nav|top-[\w-]+|header-[\w-]+|skip-link|a11y-text|journey-(?:catalog[\w-]*|nav|brand|random|active-filters)|public-footer[\w-]*)|search-(?:container|bar|dropdown[\w-]*)|app-layout|section-title)\b)/;
const documentSelector = /^(?::root|\*|html|body|body\.komi-media-hub|(?:body(?:\.komi-media-hub)?\s+)?#(?:mainContainer|mainAppLayoutContainer)|a|img|button|input|select|\[hidden\])(?:\s*::?(?:before|after))?$/;
// A shared card class inside a different route is not part of catalog SSR.
// Only remove positive ancestor matches. Keep functional pseudo-classes,
// siblings and shared alternatives when ownership is uncertain.
const otherPageAncestor = /(?:^|[ >])(?:#(?:heroSlider|watchModal)|\.komi-home-(?:storefront|discovery|hero|popular|updated|winter))[\w.-]*(?=[ >])/;
function makeCatalogCritical(css,postcss) {
  const root=postcss.parse(css);
  trimInitialSelectors(root);
  root.walkRules(rule=>{
    if (rule.parent.type==='atrule' && /keyframes$/i.test(rule.parent.name)) return;
    // Interior controls of closed dialogs are styled by the input-triggered cascade.
    const interior = /(?:#komi(?:MobileSheet|QuickAccess|SearchPanel)|\.komi-hub-tools-panel)(?:[.#][\w-]+)*(?:\s+|>)/;
    const preserve=keepsHiddenState(rule);
    const relevant=rule.selectors.filter(selector=>{
      if (!/[()+~]/.test(selector) && otherPageAncestor.test(selector)) return false;
      if (!preserve && interior.test(selector)) return false;
      return documentSelector.test(selector.trim()) || catalogSelector.test(selector) || /\.stream-(?:episodes|more|party)\b/.test(selector);
    });
    if (relevant.length) rule.selectors=relevant;
    else rule.remove();
  });
  root.walkAtRules(rule=>{
    if (rule.nodes?.length===0) rule.remove();
  });
  return root.toString();
}
function postcssPackage(){
  for(const bin of process.env.PATH.split(path.delimiter)){
    const packagePath=path.join(bin,'..','postcss','package.json');
    if(fs.existsSync(packagePath))return require(path.dirname(packagePath));
  }
  return require('postcss');
}
function buildFirstPaint(root){
  const postcss=postcssPackage();
  // Self-check conservative filtering on comma lists, hidden roots and siblings.
  const sample='#watchModal{display:none}#watchModal .only-watch{color:red}#watchModal .both,.home{color:white}#watchModal + .sibling{color:blue}@media(max-width:500px){body.komi-media-hub #shop .only-shop{color:red}}';
  const check=makeCritical(sample,postcss);
  if(check.includes('only-watch')||check.includes('only-shop')||!check.includes('display:none')||!check.includes('.home')||!check.includes('.sibling'))throw Error('Critical CSS filter self-check failed');
  const full=fs.readFileSync(path.join(root,'komi.production.css'),'utf8');
  const first=require('esbuild').transformSync(makeCritical(full,postcss),{
    loader:'css',minifyWhitespace:true,minifySyntax:true,target:['chrome100','safari15','firefox100'],charset:'utf8',legalComments:'inline'
  }).code;
  const original=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const match=original.match(/<link rel="stylesheet" href="\/komi\.production\.css\?v=[^"]+">/);
  if(!match)throw Error('Expected source stylesheet link missing');
  if(first.length>=full.length||first.length<50000)throw Error('Unexpected first-paint CSS size');
  const href=match[0].match(/href="([^"]+)"/)[1];
  const firstHref=href.replace('/komi.production.css','/komi.first-paint.css')+'&amp;critical=20261207-home-base';
  const blockingStyles=[...original.matchAll(/<link rel="stylesheet" href="\/([\w.-]+\.css)(?:\?[^"]+)?">/g)];
  const catalog=makeCatalogCritical(blockingStyles.map(([,file])=>
    file==='komi.production.css' ? full : fs.readFileSync(path.join(root,file),'utf8')).join('\n'),postcss);
  const {code:compactCatalog}=require('esbuild').transformSync(catalog,{
    loader:'css',minifyWhitespace:true,minifySyntax:true,target:['chrome100','safari15','firefox100'],charset:'utf8',legalComments:'inline'
  });
  fs.writeFileSync(path.join(root,'komi.catalog-first-paint.css'),compactCatalog);
  const tag='<link rel="stylesheet" href="'+firstHref+'" data-komi-first-paint>\n    '+match[0].replace('>',' media="print" data-komi-deferred-style="base">')+'\n    <noscript><link rel="stylesheet" href="'+href+'"></noscript>';
  fs.writeFileSync(path.join(root,'komi.first-paint.css'),first);
  fs.writeFileSync(path.join(root,'index.html'),original.replace(match[0],tag));
  console.log('First-paint stylesheet: '+Buffer.byteLength(first)+' / '+Buffer.byteLength(full)+' bytes; original full cascade retained');
  console.log('Catalog first-paint stylesheet: '+Buffer.byteLength(compactCatalog)+' bytes');
}
module.exports={makeCritical,makeCatalogCritical,buildFirstPaint,isFeatureRule};
