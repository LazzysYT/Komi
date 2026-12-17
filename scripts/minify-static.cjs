/* Build-time-only conservative minification. Keep all classic-script globals
 * and CSS cascade order. Only the three ordered head helpers are concatenated;
 * no module bundling, identifier renaming or syntax minification.
 * The tracked source files remain unchanged: run only in deployment/CI workspace. */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {transformSync}=require('esbuild');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const names=['streaming.css','komi-collection.css','komi-shop-v5.css','komi-shop-v6-goods.css','profile-studio.css','komi-bottom-nav.css','komi.production.css','app-main.js','komi-home-boot.js','komi-ads-loader.js','komi-watch-compact-v6.css','komi-hero-senku.css','komi-icon-rail.css','komi-pill-system.css','home-discovery.js','home-release-shelves.js','komi-home-seed.js','komi-living-profile.css','komi-shop-catalog.js','komi-shop-v3.js','komi-profile-extras-loader.js','komi-profile-extras.js','komi-profile-extras-catalog.js'];
const pending=[];
async function build(){
try {
  const startup=require('./build-startup.cjs').prepareStartup(root);
  for(const name of [...names,startup.name]){
    const input=path.join(root,name),output=input+'.komi-min.tmp';
    const generated=name===startup.name;
    const original=generated?Buffer.from(startup.source):fs.readFileSync(input);
    const {code}=transformSync(original.toString('utf8'),{
      loader:name.endsWith('.css')?'css':'js',sourcefile:name,
      minifyWhitespace:true,target:'esnext',charset:'utf8',legalComments:'inline'
    });
    fs.writeFileSync(output,code);
    pending.push({input,output});
    const minified=fs.readFileSync(output);
    if(name.endsWith('.js'))new vm.Script(minified.toString('utf8'),{filename:name});
    if(!minified.length)throw Error('Empty minification output: '+name);
    if(!generated&&minified.length>=original.length){fs.writeFileSync(output,original);console.log(name+': already compact; retained source');continue;}
    console.log(name+': '+original.length+' -> '+minified.length+' bytes');
  }
  const index=path.join(root,'index.html'),builtIndex=index+'.komi-min.tmp';
  const publicSiteKey=(process.env.KOMI_TURNSTILE_SITE_KEY||'').trim();
  if(publicSiteKey&&!/^[A-Za-z0-9_-]{10,128}$/.test(publicSiteKey))throw Error('Invalid public Turnstile site key');
  // Hash the bytes we serve. Keep the original order while shrinking the
  // render-blocking overrides shared by home and the catalog.
  const overrides=require('./build-override-css.cjs').prepareOverrides(startup.html,file=>
    transformSync(fs.readFileSync(path.join(root,file),'utf8'),{
      loader:'css',sourcefile:file,minifyWhitespace:true,minifySyntax:true,
      target:['chrome100','safari15','firefox100'],charset:'utf8',legalComments:'inline'
    }).code);
  const overrideInput=path.join(root,overrides.name),overrideOutput=overrideInput+'.komi-min.tmp';
  pending.push({input:overrideInput,output:overrideOutput});
  if(!overrides.css.trim())throw Error("Empty component stylesheet");
  fs.writeFileSync(overrideOutput,overrides.css);
  const marker='<meta name="komi-turnstile-sitekey" content="">';
  if(overrides.html.split(marker).length!==2)throw Error('Missing or duplicate Turnstile configuration');
  const feedEnabled=process.env.KOMI_HOME_FEED_ENABLED==='1';
  const builtHtml=overrides.html.replace(marker,'<meta name="komi-turnstile-sitekey" content="'+publicSiteKey+'">');
  fs.writeFileSync(builtIndex,feedEnabled
    ? builtHtml.replace('</head>','<meta name="komi-bounded-home-feed" content="1"></head>')
    : builtHtml);
  pending.push({input:index,output:builtIndex});
  for(const {input,output} of pending)fs.renameSync(output,input);
  require('./build-first-paint.cjs').buildFirstPaint(root);
  const {ukrainianPage}=require('../api/_locale');
  for(const file of ['index','about','contacts','security','copyright','premium']){
    const source=fs.readFileSync(path.join(root,file+'.html'),'utf8');
    fs.writeFileSync(path.join(root,'uk-'+file+'.html'),await ukrainianPage(source));
  }
  // Also protect static entry points on hosts that serve files before middleware.
  if(process.env.VITE_SUPABASE_READONLY_OFF==='true'){
    const shell=fs.readFileSync(path.join(root,'catalog-reserve/index.html'));
    for(const name of ['index','uk-index','premium','uk-premium','admin-security'])
      fs.writeFileSync(path.join(root,name+'.html'),shell);
  }
} finally {
  for(const {output} of pending)fs.rmSync(output,{force:true});
}
}
build().catch(error=>{console.error(error);process.exitCode=1;});
