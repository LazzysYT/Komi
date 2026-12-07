/* Consolidate an explicit contiguous run of unconditional document styles.
 * Keep source HTML and standalone CSS for development and other entry pages.
 * Do not cross media-specific/user-loadable links; their cascade stays intact. */
'use strict';
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');

const sources=Object.freeze([
  'public-info.css','komi-guest-audit.css','komi-party-menu.css','komi-browse.css',
  'home-cinema.css','komi-journey.css','komi-collect-motion.css','komi-mobile.css',
  'friends-obsidian.css','player-profile-obsidian.css','party-obsidian.css','cards-obsidian.css','komi-catalog-surfaces.css'
]);
// Keep the output at the same URL directory as every source, so relative
// assets continue to resolve from the root.
const prefix='komi.overrides-';

function prepareOverrides(html, read) {
  const head=html.match(/<head\b[^>]*>[\s\S]*?<\/head>/i);
  if(!head) throw Error('CSS overrides: missing document head');
  const tags=sources.map(file=>{
    const pattern='<link rel="stylesheet" href="/'+file.replaceAll('.','\\.')+'\\?v=[\\w.-]+">';
    const matches=[...head[0].matchAll(new RegExp(pattern,'g'))];
    if(matches.length!==1) throw Error('CSS overrides: expected one unconditional link for '+file);
    return matches[0];
  });
  for(let i=1;i<tags.length;i++){
    const prev=tags[i-1];
    if(tags[i].index<prev.index+prev[0].length || head[0].slice(prev.index+prev[0].length,tags[i].index).trim())
      throw Error('CSS overrides: expected contiguous original cascade order');
  }
  const css=sources.map(file=>{
    const source=read(file);
    // These statements are scoped to one stylesheet or must precede other rules.
    // Don't rewrite them silently if a future stylesheet adds one.
    if(/@(?:charset|import|namespace)\b/i.test(source)) throw Error('CSS overrides: non-combinable statement in '+file);
    return '/* '+file+' */\n'+source.trimEnd()+'\n';
  }).join('\n');
  const digest=crypto.createHash('sha256').update(css).digest('hex').slice(0,16);
  const name=prefix+digest+'.css';
  const start=head.index+tags[0].index;
  const last=tags.at(-1);
  const end=head.index+last.index+last[0].length;
  return {name,css,html:html.slice(0,start)+'<link rel="stylesheet" href="/'+name+'">'+html.slice(end)};
}

function readOverrides(root,html){
  return prepareOverrides(html,name=>fs.readFileSync(path.join(root,name),'utf8'));
}

module.exports={sources,prepareOverrides,readOverrides};
