'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {chromium}=require(process.env.KOMI_PLAYWRIGHT||'playwright');
const origin='https://komi.fixture';
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');

(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.KOMI_CHROME?{executablePath:process.env.KOMI_CHROME}:{})});
 try {
  const page=await browser.newPage();
  const requests=[];
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)throw Error('Voice lookup must not download the provider page or media');
   if(url.pathname!=='/api/mikai')return route.fulfill({body:'<!doctype html><title>Komi fixture</title>'});
   const episode=url.searchParams.get('episode');
   requests.push(episode);
   if(episode==='8')return route.fulfill({status:503,json:{error:'mikai_unavailable'}});
   return route.fulfill({json:{sources:[
    {provider:'MoonAnime',kind:'voice',team:'Студия',url:'https://moonanime.art/fixture/7'},
    {provider:'Ashdi',kind:'sub',team:'Субтитри',url:'https://ashdi.vip/fixture/7'},
    {provider:'MoonAnime',kind:'voice',team:'Fake',url:'https://fake@moonanime.art/fixture/7'},
    {provider:'Fenix',kind:'voice',team:'Fake',url:'https://fenixplay.xyz.invalid/fixture/7'},
    {provider:'MoonAnime',kind:'voice',team:'Fake',url:'https://moonanime.art/native.mp4'},
    {provider:'AniHub',kind:'voice',team:'Metadata only',url:'https://anihub.in.ua/anime/slug'}
   ]}});
  });
  await page.goto(origin);
  await page.addScriptTag({content:read('komi-mikai.js')});
  const result=await page.evaluate(async()=>{
   const [episode,repeated]=await Promise.all([KomiMikai.episodeSources(513,7),KomiMikai.episodeSources(513,7)]);
   const unavailable=await KomiMikai.episodeSources(513,8);
   const invalid=await KomiMikai.episodeSources(513,0);
   return {episode,repeated,unavailable,invalid,iframes:document.querySelectorAll('iframe,a').length};
  });
  assert.deepEqual(result.episode,{
   'UKR · Студия (Плеер MoonAnime)':'https://moonanime.art/fixture/7',
   'UKR SUB · Субтитри (Плеер Ashdi)':'https://ashdi.vip/fixture/7'
  });
  assert.deepEqual(result.repeated,result.episode);
  assert.deepEqual(result.unavailable,{});
  assert.deepEqual(result.invalid,{});
  assert.equal(result.iframes,0);
  assert.deepEqual(requests,['7','8']);
  console.log('PASS exact Mikai track lookup, HTTPS host allowlist, caching and fallback without outbound links');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
