'use strict';
// Network-isolated geometry check. All wallet values are test inputs only.
const {chromium,firefox,webkit}=require('playwright');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const widths=[320,360,375,390,414,768,1024,1280,1366,1440,1920];
async function check(engine,driver){
 const browser=await driver.launch({timeout:45000});
 try{
  const p=await browser.newPage({reducedMotion:'reduce'});
  await p.route('**/*',route=>{
   const url=new URL(route.request().url());
   const file=path.resolve(root,url.pathname==='/'?'index.html':url.pathname.slice(1));
   if(url.origin!=='https://ui.test'||!file.startsWith(root+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile())return route.abort();
   return route.fulfill({path:file});
  });
  await p.goto('https://ui.test/');
  await p.locator('#komiJourneyAccount').waitFor();
  for(const width of widths){
   await p.setViewportSize({width,height:width===1366?768:900});
   const failures=await p.evaluate(()=>{
    const wallet=document.querySelector('#komiHeaderAniCoin');
    wallet.hidden=false;
    document.querySelector('#komiHeaderNotifications').hidden=false;
    const failures=[];
    for(const amount of [0,999,9999,99999,999999,1000000]){
     document.querySelector('#komiHeaderAniCoinValue').textContent=amount.toLocaleString('ru-RU');
     const buttons=[...document.querySelectorAll('#komiMasthead :is(.komi-journey-brand,.komi-top-control,.komi-journey-nav > a,.komi-journey-nav > button,[data-lang],#komiHeaderNotifications,.komi-header-friends)')];
     const rects=buttons.map(el=>[el.id||el.getAttribute('aria-label')||el.className,el.getBoundingClientRect()]).filter(([,r])=>r.width&&r.height).sort((a,b)=>a[1].left-b[1].left);
     if(!wallet.offsetWidth||document.documentElement.scrollWidth>innerWidth)failures.push([amount,'wallet or overflow']);
     rects.forEach(([name,r],i)=>{
      if(r.left<-.5||r.right>innerWidth+.5||(i&&rects[i-1][1].right>r.left+.5))failures.push([amount,name,Math.round(r.left),Math.round(r.right),rects[i-1]?.[0]]);
     });
    }
    return failures;
   });
   console.log(engine,width,JSON.stringify(failures));
   if(failures.length)process.exitCode=1;
  }
 }finally{await browser.close()}
}
(async()=>{for(const [engine,driver] of Object.entries({chromium,firefox,webkit}))await check(engine,driver).catch(e=>{console.error(engine,e.message);process.exitCode=1})})().catch(e=>{console.error(e);process.exitCode=1});
