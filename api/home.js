'use strict';
const fs=require('node:fs');
const path=require('node:path');
const daily=require('../komi-home-boot');
const viewport=/<meta\s+name="viewport"\s+content="[^"]*"\s*>/i;
const safeArt=/^\/assets\/hero\/daily\/[1-9]\d{0,11}-[A-Za-z0-9]+\.webp$/;
let template, cached;
function shell() {
  return template ??= fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
}
function inlineHomeStyles(source) {
  // These assets contain no imports or URL-relative resources. Keeping their
  // exact cascade slots avoids two critical round trips without a style flash.
  const critical = {
    'komi-hero-senku.css': () => fs.readFileSync(path.join(__dirname,'..','komi-hero-senku.css'),'utf8'),
    'komi-bottom-nav.css': () => fs.readFileSync(path.join(__dirname,'..','komi-bottom-nav.css'),'utf8'),
  };
  return source.replace(/<link rel="stylesheet" href="\/(komi-hero-senku\.css|komi-bottom-nav\.css)\?v=[\w.-]+">/g,(tag,name)=>{
    try {
      const css=critical[name]();
      if (/<\/style|url\s*\(|@(?:charset|import|namespace)\b/i.test(css)) return tag;
      return '<style data-komi-inline-css="'+name+'">'+css+'</style>';
    } catch {return tag;}
  });
}
function renderDailyHome(source, now=Date.now()) {
  const lead=daily.lead(now);
  const art=daily.artwork(lead);
  if (!safeArt.test(art) || !viewport.test(source)) return source;
  // Keep shared cosmetics available on home. Fetch route-only sheets in
  // their original cascade slots when the corresponding view opens.
  const publicShell=inlineHomeStyles(source).replace(
    /(<link rel="stylesheet") href=("[^"]+" media="print" (?:data-komi-collection-style|data-komi-deferred-style="(?:shop|watch|profile|living|cosmetics|editions|comment-design)")>)/g,
    '$1 data-komi-route-style-href=$2').replace(
    /(<link rel="stylesheet") href=("\/komi\.production\.css[^"]*" media="print" data-komi-deferred-style="base">)/,
    '$1 data-komi-home-base-href=$2').replace(
    /<script defer src="(\/komi-winter\.js(?:\?v=[\w.-]+)?)"><\/script>/,
    (_tag,url)=>'<template data-komi-winter-after-hero="'+url+'"></template>');
  // These adapters wrap the player mount in source order; a public visit
  // does not need any of their code until the watch view opens.
  const homeShell=publicShell.replace(
    /<script defer src="\.\/(cinema-layout-v3|cinema-hud-v4|cinema-clean-v5|cinema-watch-monochrome|komi-watch-compact-v6)(\.js(?:\?v=[\w.-]+)?)"><\/script>/g,
    (_tag,name,suffix)=>'<script data-komi-watch-module data-src="/'+name+suffix+'"></script>');
  const markup=homeShell.replace(viewport,tag=>tag+
    '\n    <link rel="preload" as="image" href="'+art+'" fetchpriority="high" referrerpolicy="no-referrer" data-komi-hero-preload>');
  return markup.replace(/<template class="komi-boot-real-hero">[\s\S]*?<\/template>/, fragment=>
    fragment.replace(new RegExp('<article\\b[^>]*data-komi-anime-id="'+lead+'"[^>]*>[\\s\\S]*?<\\/article>'), slide=>
      slide.replace(/<img\b[^>]*class="komi-hub-hero-art"[^>]*>/, image=>
        image.replace(/\bsrc="[^"]*"/,'src="'+art+'"').replace(/\bdecoding="[^"]*"/,'decoding="sync"'))));
}
function ttl(now) {
  // Never serve yesterday's priority hint after a Kyiv-day boundary.
  const lead=daily.lead(now);
  let left=0,right=300;
  if (daily.lead(now+right*1000)===lead) return right-1;
  while (right-left>1) {
    const mid=Math.floor((left+right)/2);
    if (daily.lead(now+mid*1000)===lead) left=mid;
    else right=mid;
  }
  return Math.max(0,left-1);
}
// Start the same requests as the HTML before Chrome parses the shell.
// Derive revisioned URLs from the built markup to avoid duplicate downloads.
function homeHints(markup, lead) {
  const art=daily.artwork(lead);
  if (!safeArt.test(art) || !markup.includes('href="'+art+'" fetchpriority="high"')) return '';
  const hints=['<'+art+'>; rel=preload; as=image; fetchpriority=high; referrerpolicy=no-referrer'];
  for(const [,url] of markup.matchAll(/<link rel="(?:stylesheet|preload" as="script)" href="(\/(?:komi-home-entry\.js|streaming\.css|komi\.first-paint\.css)\?v=[\w.-]+(?:&amp;critical=[\w.-]+)?)"/g)){
    const type=url.startsWith('/komi-home-entry.')?'script':'style';
    hints.push('<'+url.replace('&amp;','&')+'>; rel=preload; as='+type);
  }
  return hints.join(', ');
}
function handler(req,res) {
  if (!['GET','HEAD'].includes(req.method)) {
    res.statusCode=405; res.setHeader('Allow','GET, HEAD'); return res.end();
  }
  const query=new URL(req.url,'https://komianime.online').searchParams;
  const useHero=!query.has('anime')&&!query.has('watch-party');
  const now=Date.now();
  const lead=daily.lead(now);
  if (useHero && cached?.lead!==lead) {
    const markup=renderDailyHome(shell(),now);
    cached={lead,markup,hints:homeHints(markup,lead)};
  }
  if (useHero && cached.hints) res.setHeader('Link',cached.hints);
  res.statusCode=200;
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Cache-Control','public, max-age=0, must-revalidate');
  res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage='+(useHero?ttl(now):60)+', must-revalidate');
  res.end(req.method==='HEAD' ? undefined : useHero ? cached.markup : shell());
}
module.exports=handler;
module.exports.renderDailyHome=renderDailyHome;
module.exports.ttl=ttl;
if (require.main===module) process.stdout.write(renderDailyHome(shell()));
