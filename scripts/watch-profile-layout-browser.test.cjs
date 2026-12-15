'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const {chromium} = require('playwright');
const animePage = require('../api/anime');
const root = path.resolve(__dirname, '..');
const origin = 'https://komianime.online';
const output = process.env.KOMI_LAYOUT_SCREENSHOTS;
const art = '/assets/hero/daily/61967-pn7ZN5POA455AqIVejsL4YiKxiSv2.webp';
const cover = '/assets/hero/daily/61469-nVjUqzoZXDGXajjged1ZhUpj1jrv2.webp';
const portrait = '/assets/collection/frieren/frieren.webp';
const owner = 'qa_owner';
const id = '99001';
const uid = 'dc218409-9610-4557-a2d0-b4d301eba8db';
const longTitle = 'Очень длинное название аниме про путешествие после бури и возвращение домой';
const source = number => ({
  'RUS · Студия': 'https://kodikplayer.com/player?episode=' + number,
  'UKR SUB · Команда': 'https://media.test/player?subtitles=' + number,
  'UKR · Дубляж (Плеер CVH)': 'https://media.test/player?ukrainian=' + number
});
const episodes = [
  {number:1, season:1, sources:source(1), preview:origin + cover, duration:1440},
  {number:2, season:1, sources:source(2), preview:'https://media.test/frames/episode-2.webp', duration:1450},
  {number:3, season:1, sources:source(3)},
  {number:1, season:2, sources:source(4)}
];
const title = {id,shikimoriId:Number(id),title:longTitle,type:'ТВ Сериал',year:2026,shikiRating:8,
  poster:origin + portrait,banner:origin + art,episodeCount:4,episodes,genres:['Фэнтези'],
  desc:'После бури герои возвращаются домой и снова встречают старых друзей.',komiDetailsLoaded:true};
const empty = {...title,id:'99002',shikimoriId:99002,title:'Анонсируемый сезон',episodes:[],episodeCount:0};
const rows = [title,empty].map(data=>({data,shikimori_id:data.shikimoriId,updated_at:null}));
const tinyGif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');

async function serveTitle(url, route) {
  const previousFetch = global.fetch;
  global.fetch = async () => Response.json(rows.filter(row=>row.shikimori_id === Number(url.pathname.split('/').at(-1))));
  try {
    const headers = {};
    let content;
    const response = {setHeader(name,value){headers[name]=value;},end(value){content=value;}};
    await animePage({method:'GET',query:{...Object.fromEntries(url.searchParams),id:url.pathname.split('/').at(-1)}},response);
    return await route.fulfill({status:response.statusCode,headers,body:content});
  } finally {
    global.fetch = previousFetch;
  }
}

async function launch() {
  return chromium.launch({headless:true,executablePath:process.env.KOMI_CHROMIUM||process.env.KOMI_CHROME||undefined});
}
async function fixture(browser,width) {
  const page = await browser.newPage({viewport:{width,height:width>=1024?1000:900},deviceScaleFactor:1});
  page.setDefaultTimeout(6500);
  await page.route('**/*', async route=>{
    const url = new URL(route.request().url());
    const file = decodeURIComponent(url.pathname.slice(1));
    if(['media.test','kodikplayer.com'].includes(url.hostname) && url.pathname === '/player')
      return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><style>body{margin:0;background:#171717 url("'+origin+art+'") center/cover;height:100vh;display:grid;place-items:center}button{border:0;border-radius:50%;width:62px;height:62px;color:white;background:#141414dd;font-size:26px}</style><button aria-label="Воспроизвести">▶</button>'});
    if(url.hostname === 'media.test' && file.endsWith('.gif'))return route.fulfill({contentType:'image/gif',body:tinyGif});
    if(url.hostname === 'media.test' && file.startsWith('frames/'))return route.fulfill({path:path.join(root,art)});
    if(url.origin !== origin) return route.fulfill({json:{}});
    if(/^anime\/\d+$/.test(file))return serveTitle(url,route);
    if(url.pathname==='/api/poster')return route.fulfill({path:path.join(root,portrait)});
    if(url.pathname.startsWith('/api/'))return route.fulfill({json:{}});
    const location=path.resolve(root, file && file!=='profile' ? file : 'index.html');
    if(!location.startsWith(root+path.sep)||!fs.existsSync(location)||!fs.statSync(location).isFile())return route.fulfill({status:404,body:''});
    return route.fulfill({path:location});
  });
  return page;
}
async function ready(page) {
  await page.waitForFunction(()=>typeof window.openWatchModal==='function' && !!window.KomiMobileSheets);
  await page.evaluate(({title,empty})=>{
    animeList=[title,empty];
    komiMaybeOpenSeoAnime();
  },{title,empty});
}
const rect = locator => locator.evaluate(el=>{
  const b=el.getBoundingClientRect();
  return {x:b.left,y:b.top,r:b.right,b:b.bottom,w:b.width,h:b.height};
});
async function noOverflow(page) {
  const result=await page.evaluate(()=>{
    const viewport=innerWidth;
    const scroll=document.documentElement.scrollWidth;
    const outside=scroll<=viewport+1?[]:[...document.querySelectorAll('body *')].filter(element=>{
      const box=element.getBoundingClientRect();
      return box.width>0 && box.right>viewport+1 && getComputedStyle(element).visibility==='visible';
    }).slice(0,12).map(element=>[element.tagName,element.className,Math.round(element.getBoundingClientRect().right)]);
    return {viewport,scroll,outside};
  });
  assert.ok(result.scroll<=result.viewport+1,JSON.stringify(result));
}
async function capture(page,name,width) {
  if(output && [390,1440].includes(width)){
    fs.mkdirSync(output,{recursive:true});
    const viewport=page.viewportSize();
    if(width===390)await page.setViewportSize({width,height:1150});
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.locator(':is(.profile-cover,.komi-episode-thumb) img:visible').evaluateAll(images=>Promise.allSettled(images.map(image=>image.decode())));
    await page.screenshot({path:path.join(output,name+'-'+width+'.png'),animations:'disabled'});
    await page.setViewportSize(viewport);
  }
}

test('real episode route uses the shared header and preserves episode, source and keyboard controls', {timeout:100000}, async()=>{
  const browser=await launch();
  try {
    for(const width of [1920,1440,1024,980,768,390,320]){
      const page=await fixture(browser,width);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(origin+'/anime/'+id+'?season=1&episode=2#player',{waitUntil:'domcontentloaded'});
      await page.waitForURL(url=>url.pathname==='/'&&url.searchParams.get('anime')===id);
      await ready(page);
      const screen=page.locator('#watchModal');
      const heading=screen.getByRole('heading',{name:longTitle,exact:true});
      const frame=screen.locator('.player-wrapper iframe');
      const sidebar=screen.locator('.komi-watch-sidebar');
      const masthead=page.locator('.komi-hub-overlay');
      await heading.waitFor();
      await frame.waitFor();
      await sidebar.locator('.komi-watch-side-heading .komi-episode-follow-control')
        .getByRole('button',{name:/уведомлен/}).waitFor();
      assert.equal(await screen.locator('.komi-watch-stage > #komiAnimeComments').count(),1);
      assert.match(await frame.getAttribute('src'),/^https:\/\/kodikplayer\.com\/player\?episode=2$/);
      assert.equal(new URL(page.url()).hash,'#player');
      assert.equal(await masthead.getByRole('button',{name:'Быстрый поиск',exact:true}).isVisible(),true);
      assert.equal(await screen.locator('.komi-cinema-topbar,.komi-watch-rail').count(),0);
      assert.equal(await page.locator('#mainContainer').isVisible(),false);
      const atmosphere=page.locator('.komi-winter-atmosphere');
      if(await atmosphere.count()) assert.equal(await atmosphere.evaluate(el=>getComputedStyle(el).display),'none');
      assert.match(await heading.locator('..').innerText(),/Сезон 1 · Серия 2 из 3/);
      assert.equal(await sidebar.locator('[aria-current="true"] img').getAttribute('src'),episodes[1].preview);
      assert.equal(await sidebar.locator('[data-episode-number="3"] img').count(),0);
      assert.match(await sidebar.locator('[aria-current="true"]').innerText(),/Сейчас/);
      const badge=sidebar.locator('[aria-current="true"] .komi-episode-current-badge');
      assert.equal(await badge.textContent(),'Сейчас');
      assert.match(await sidebar.locator('[aria-current="true"] .komi-episode-detail').textContent(),/24 мин/);
      assert.equal(await badge.evaluate(el=>getComputedStyle(el).borderRadius),'999px');
      assert.equal(await sidebar.locator('[aria-current="true"]').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(250, 250, 250)');
      if(width<768) assert.equal(await masthead.getByRole('navigation',{name:'Основная навигация'}).isVisible(),false);
      if([1440,390,320].includes(width)){
        // Paint all three episode states in the real grid and list; the guest
        // fixture must not write an actual watch-history entry to Supabase.
        const watched=sidebar.locator('.komi-episode-number[data-episode-number="1"]');
        const future=sidebar.locator('.komi-episode-number[data-episode-number="3"]');
        const numberStyle=el=>{const css=getComputedStyle(el); return [css.backgroundColor,css.color];};
        for(const mode of ['list','grid']){
          await sidebar.locator('[data-view="'+mode+'"]').click();
          await page.mouse.move(2,2);
          await watched.evaluate(el=>el.classList.add('komi-episode-watched'));
          await page.waitForFunction(()=>{
            const css=getComputedStyle(document.querySelector('#watchModal .komi-watch-sidebar .komi-episode-number[data-episode-number="1"]'));
            return css.backgroundColor==='rgba(255, 255, 255, 0.02)' && css.color==='rgba(255, 255, 255, 0.35)';
          });
          assert.deepEqual(await sidebar.locator('[aria-current="true"].komi-episode-number').evaluate(numberStyle),['rgb(250, 250, 250)','rgb(5, 5, 5)']);
          assert.deepEqual(await watched.evaluate(numberStyle),['rgba(255, 255, 255, 0.02)','rgba(255, 255, 255, 0.35)']);
          assert.deepEqual(await future.evaluate(numberStyle),['rgba(255, 255, 255, 0.06)','rgb(250, 250, 250)']);
        }
        await sidebar.locator('[data-view="list"]').click();
        const lights=screen.getByRole('button',{name:'Режим кинотеатра',exact:true});
        assert.match(await lights.locator('use').getAttribute('href'),/navigation-icons\.svg#tv$/);
        await lights.click();
        await page.mouse.move(2,2);
        await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#watchModal .komi-watch-sidebar')).opacity)===.1);
        assert.equal(await frame.evaluate(el=>getComputedStyle(el).opacity),'1');
        assert.equal(await lights.getAttribute('aria-pressed'),'true');
        await noOverflow(page);
        await page.keyboard.press('Escape');
        assert.equal(await lights.getAttribute('aria-pressed'),'false');
        assert.equal(await screen.locator('.player-wrapper iframe').isVisible(),true);
        assert.equal(await lights.evaluate(el=>el===document.activeElement),true);
        // On phones the exit button is below the episode list; Playwright's
        // real click scrolls it into view before the layout measurements.
        await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      }
      await noOverflow(page);
      const [videoBox,sideBox,headBox,headerBox]=await Promise.all([rect(frame),rect(sidebar),rect(heading),rect(masthead)]);
      assert.ok(Math.abs(videoBox.w/videoBox.h-16/9)<.06,JSON.stringify({width,videoBox}));
      assert.ok(headerBox.b<=headBox.y+1 && headBox.b<=videoBox.y+1,JSON.stringify({width,headerBox,headBox,videoBox}));
      if(width>=768) {
        assert.ok(videoBox.r<=sideBox.x+1 && Math.abs(videoBox.y-sideBox.y)<4,JSON.stringify({width,videoBox,sideBox}));
        const maxVideo=(page.viewportSize().height-310)*16/9;
        assert.ok(sideBox.w>=279 && sideBox.w<=341,JSON.stringify({width,sideBox}));
        if (videoBox.x>width*.04 || sideBox.r<width*.95) {
          // A wide, short viewport is constrained by the space below the header.
          assert.ok(Math.abs(videoBox.w-maxVideo)<4 && Math.abs(videoBox.x-(width-sideBox.r))<4,
            JSON.stringify({width,videoBox,sideBox,maxVideo}));
        }
        assert.ok(videoBox.b+46<=page.viewportSize().height,'Playback controls must fit below the frame');
      }
      const firstRow=screen.getByRole('group',{name:'Плеер, перевод и серии',exact:true});
      if(width>=980){
        const label=firstRow.locator('label[for="komiWatchPlayerSelect"]');
        assert.equal(await label.textContent(),'Плеер');
        const bounds=await rect(label);
        const selectorBounds=await rect(firstRow.locator('#komiWatchPlayerSelect'));
        assert.ok(bounds.w>20 && bounds.r<=selectorBounds.x+1 && bounds.y>=selectorBounds.y && bounds.b<=selectorBounds.b,
          'the visible provider caption and select share one row');
        const fits=await firstRow.locator('#komiWatchPlayerSelect').evaluate(select=>{
          const css=getComputedStyle(select);
          const ctx=document.createElement('canvas').getContext('2d');
          ctx.font=[css.fontWeight,css.fontSize,css.fontFamily].join(' ');
          const space=select.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
          return css.appearance==='none'&&space>=ctx.measureText(select.selectedOptions[0].textContent).width;
        });
        assert.ok(fits,'the selected provider name fits in the control');
      }
      const secondRow=screen.getByRole('group',{name:'Действия просмотра',exact:true});
      const [provider,voice,tabs,prev,next,cinema,share,more,first,actions]=await Promise.all([
        rect(firstRow.locator('#komiWatchPlayerSelect')),
        rect(firstRow.getByLabel('Выбрать перевод для текущей серии')),
        rect(firstRow.getByRole('group',{name:'Тип перевода'})),
        rect(firstRow.locator('#komiPrevEpisode')),rect(firstRow.locator('#komiNextEpisode')),
        rect(secondRow.getByRole('button',{name:'Режим кинотеатра',exact:true})),
        rect(secondRow.getByRole('button',{name:'Поделиться ссылкой на серию',exact:true})),
        rect(secondRow.locator('.komi-deck-more > summary')),rect(firstRow),rect(secondRow)
      ]);
      assert.ok(videoBox.b<=first.y+1 && first.b<=actions.y+1,JSON.stringify({width,videoBox,first,actions}));
      if(width<=480) {
        const geometry=JSON.stringify({width,provider,tabs,voice,prev,next});
        assert.ok(provider.r<=prev.x+1 && prev.r<=next.x+1 && next.r<=first.r+1,geometry);
        assert.ok([prev,next].every(box=>Math.abs(box.y-provider.y)<2),geometry);
        assert.ok(Math.max(provider.b,prev.b,next.b)<=Math.min(tabs.y,voice.y)+1,geometry);
        assert.ok(tabs.r<=voice.x+1 && voice.r<=first.r+1 && Math.abs(tabs.y-voice.y)<2,geometry);
        assert.ok(provider.w>=140 && voice.w>=140 && voice.b<=first.b+1,geometry);
      } else {
        assert.ok(provider.r<=tabs.x+1 && tabs.r<=voice.x+1 && voice.r<=prev.x+1 && prev.r<=next.x+1,JSON.stringify({width,provider,tabs,voice,prev,next}));
        assert.ok([provider,tabs,voice,prev,next].every(box=>Math.abs(box.y-provider.y)<2),JSON.stringify({width,provider,tabs,voice,prev,next}));
      }
      const [listButton,favoriteButton,togetherButton]=await Promise.all([
        rect(secondRow.locator('.komi-status-picker > summary')),
        rect(secondRow.locator('.komi-compact-favorite')),
        rect(secondRow.getByRole('button',{name:'Смотреть вместе',exact:true}))
      ]);
      assert.ok(listButton.r<=favoriteButton.x+1 && favoriteButton.r<=togetherButton.x+1 && togetherButton.r<=cinema.x+1,
        JSON.stringify({width,listButton,favoriteButton,togetherButton,cinema}));
      assert.ok(cinema.r<=share.x+1 && share.r<=more.x+1 && more.r<=actions.r+1 && Math.abs(cinema.y-more.y)<2,JSON.stringify({width,cinema,share,more,actions}));
      assert.equal(await screen.locator('.komi-episodes-toggle').count(),0);
      assert.equal(await secondRow.locator('.komi-cinema-lights-label').isVisible(),false);
      await page.waitForFunction(()=>getComputedStyle(document.getElementById('watchModal')).backgroundColor==='rgb(9, 9, 13)',undefined,{timeout:2500});
      assert.equal(await screen.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(9, 9, 13)');
      if(width<768) assert.ok(actions.b<=sideBox.y+1,JSON.stringify({width,sideBox,actions}));
      const cardHeight=await sidebar.locator('.komi-episode-list .komi-episode-number').first().evaluate(el=>el.getBoundingClientRect().height);
      assert.equal(cardHeight,54,JSON.stringify({width,cardHeight}));
      const [episodeHeading,episodeSearch]=await Promise.all([
        rect(sidebar.locator('.komi-watch-side-heading')),rect(sidebar.locator('.komi-episode-search input'))
      ]);
      assert.equal(episodeSearch.y-episodeHeading.b,12,JSON.stringify({width,episodeHeading,episodeSearch}));
      if(width===1920 || width===390){
        const extras=screen.locator('.komi-clean-extras');
        await extras.locator('summary').first().click();
        const card=extras.locator('.komi-journey-related .komi-discovery-card').first();
        const poster=card.locator('.komi-discovery-poster');
        const image=poster.locator('img');
        await poster.scrollIntoViewIfNeeded();
        await page.waitForFunction(()=>document.querySelector('#watchModal .komi-journey-related img')?.complete);
        assert.equal(await card.evaluate(el=>getComputedStyle(el).textDecorationLine),'none');
        assert.ok(await image.evaluate(el=>el.naturalWidth>1&&!el.src.endsWith('/anime-artwork.svg')));
        assert.equal(await card.getAttribute('href'),'/anime/'+empty.id);
        const bounds=await rect(poster);
        assert.ok(Math.abs(bounds.w/bounds.h-2/3)<.06,JSON.stringify({width,bounds}));
        await noOverflow(page);
        await extras.locator('summary').first().click();
      }
      await capture(page,'watch',width);
      await page.evaluate(()=>document.documentElement.style.fontSize='125%');
      await noOverflow(page);
      const back=screen.getByRole('link',{name:'К карточке аниме'});
      await page.keyboard.press('Tab');
      await back.focus();
      assert.equal(await back.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await page.evaluate(()=>document.documentElement.style.removeProperty('font-size'));
      if(width===1440){
        await page.evaluate(()=>{window.createWatchPartyFromAnime=(...args)=>{window.watchPartyProbe=args;};});
        await secondRow.getByRole('button',{name:'Смотреть вместе',exact:true}).click();
        assert.deepEqual((await page.evaluate(()=>window.watchPartyProbe)).slice(0,5),[id,'',false,1,'RUS · Студия']);
        assert.match(await frame.getAttribute('src'),/episode=2$/);
        const theater=screen.getByRole('button',{name:'Режим кинотеатра',exact:true});
        await theater.click();
        assert.ok((await rect(sidebar)).y>(await rect(frame)).b);
        await theater.click();
        const menu=screen.locator('.komi-deck-more > summary');
        await menu.click();
        await page.keyboard.press('Escape');
        assert.equal(await menu.evaluate(el=>!el.parentElement.open&&el===document.activeElement),true);
        await menu.click();
        await screen.getByRole('button',{name:/На весь экран/}).click();
        await page.waitForFunction(()=>document.fullscreenElement?.classList.contains('player-wrapper') || document.querySelector('#watchModal').classList.contains('komi-watch-fullscreen'));
        assert.ok(await page.evaluate(()=>!document.fullscreenElement||!document.fullscreenElement.querySelector('.komi-hub-overlay')));
        await page.evaluate(()=>document.fullscreenElement ? document.exitFullscreen() : document.querySelector('#watchModal').classList.remove('komi-watch-fullscreen'));
        await screen.getByRole('button',{name:/^Субтитры · /}).click();
        const colors=el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).color];
        await page.waitForFunction(()=>{
          const selected=getComputedStyle(document.querySelector('#watchModalContent .komi-track-tab[aria-pressed="true"]'));
          const unselected=getComputedStyle(document.querySelector('#watchModalContent .komi-track-tab[aria-pressed="false"]'));
          return selected.backgroundColor==='rgb(250, 250, 250)' && selected.color==='rgb(5, 5, 5)' &&
            unselected.backgroundColor==='rgba(255, 255, 255, 0.05)' && unselected.color==='rgba(255, 255, 255, 0.75)';
        },undefined,{timeout:2500});
        assert.deepEqual(await screen.locator('.komi-track-tab[aria-pressed="true"]').evaluate(colors),['rgb(250, 250, 250)','rgb(5, 5, 5)']);
        assert.deepEqual(await screen.locator('.komi-track-tab[aria-pressed="false"]').evaluate(colors),['rgba(255, 255, 255, 0.05)','rgba(255, 255, 255, 0.75)']);
        await screen.getByLabel('Выбрать перевод для текущей серии').selectOption('UKR SUB · Команда');
        assert.match(await frame.getAttribute('src'),/subtitles=2/);
        await page.reload({waitUntil:'domcontentloaded'});
        await page.waitForURL(url=>url.pathname==='/'&&url.searchParams.get('anime')===id);
        await ready(page);
        assert.match(await frame.getAttribute('src'),/subtitles=2/);
        await screen.locator('#komiNextEpisode').click();
        await screen.getByText('Сезон 1 · Серия 3 из 3',{exact:true}).waitFor();
        assert.match(await frame.getAttribute('src'),/subtitles=3/);
        await sidebar.getByRole('button',{name:'Сезон 2'}).click();
        await screen.getByText('Сезон 2 · Серия 1 из 1',{exact:true}).waitFor();
        await back.click();
        await page.waitForURL(origin+'/anime/'+id);
        assert.equal(await page.getByRole('heading',{name:longTitle,exact:true}).isVisible(),true);
        assert.equal(await page.locator('#komiSeoRelations .komi-title-relation-current[aria-current="page"]').isVisible(),true);
        assert.deepEqual(await page.locator('.komi-title-backdrop img').evaluate(el=>{const s=getComputedStyle(el);return [s.filter,s.opacity];}),['blur(12px)','0.32']);
        assert.equal(await page.locator('#komiSeoPoster').evaluate(el=>getComputedStyle(el).filter),'none');
      }
      if([390,320].includes(width)){
        const inlineTabs=firstRow.getByRole('group',{name:'Тип перевода'});
        await inlineTabs.getByRole('button',{name:/^Субтитры · /}).focus();
        await page.keyboard.press('Enter');
        assert.equal(await inlineTabs.getByRole('button',{name:/^Субтитры · /}).getAttribute('aria-pressed'),'true');
        const more=secondRow.locator('.komi-deck-more > summary');
        await more.click();
        const control=screen.getByRole('button',{name:/^Озвучка:/});
        await control.click();
        const sheet=page.getByRole('dialog',{name:'Озвучка и субтитры'});
        await sheet.getByRole('button',{name:/Студия.*RU/}).waitFor();
        assert.equal(await sheet.locator('.komi-track-tab[aria-pressed="true"]').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(250, 250, 250)');
        await sheet.getByRole('button',{name:/^Субтитры · /}).click();
        assert.equal(await sheet.getByRole('button',{name:/^Субтитры · /}).getAttribute('aria-pressed'),'true');
        await noOverflow(page);
        await page.keyboard.press('Escape');
        assert.equal(await more.evaluate(el=>el===document.activeElement),true);
        await page.evaluate(async id=>openWatchModal(id),empty.id);
        assert.equal(await screen.getByText(/Серий для просмотра пока нет|серии.*пока не добавлены/i).isVisible(),true);
        assert.equal(await sidebar.count(),0);
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('owner and public profile use real tab, privacy, statistics and cosmetics renderers', {timeout:85000}, async()=>{
  const browser=await launch();
  try{
    for(const width of [1440,1024,390,320]){
      const page=await fixture(browser,width);
      await page.goto(origin+'/profile',{waitUntil:'domcontentloaded'});
      await ready(page);
      await page.getByRole('button',{name:'Войти в профиль'}).waitFor();
      await page.evaluate(async ({owner,uid,id,portrait,cover})=>{
        const personal={avatar:location.origin+portrait,banner:location.origin+cover,displayName:'Наблюдатель звёзд',title:'Хранитель историй',frame:'white',status:'Люблю приключения и хорошие истории.',regDate:'4 декабря 2026'};
        let edits=[];
        const user={id:uid};
        const data={
          komi_profiles:[{user_id:uid,username:owner}],
          komi_premium_badges:[{user_id:uid}],
          komi_premium_media:[{user_id:uid,avatar_path:'profile.gif',background_path:'cover.gif'}],
          komi_premium_cosmetic_equips:[{user_id:uid,frame_id:'frame_ghoul_seal'}],
        };
        function query(table,values=null){
          let saved=null;
          const result={
            select:()=>result,eq:()=>result,limit:()=>result,abortSignal:()=>result,order:()=>result,
            update:fields=>{edits.push(fields);saved={...fields,avatar_url:personal.avatar};return result;},
            maybeSingle:async()=>({data:saved}),single:async()=>({data:saved}),
            then:resolve=>Promise.resolve({data:values??data[table]??[],count:27}).then(resolve)
          };
          return result;
        }
        const client={
          from:query, rpc:name=>query('',{
            komi_read_profile_watch_seconds:16100,
            komi_privacy:{invisible:false,hide_profile:false}
          }[name]??[]),
          auth:{getSession:async()=>({data:{session:{user}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},
          storage:{from:()=>({getPublicUrl:path=>({data:{publicUrl:'https://media.test/'+path}})})}
        };
        window.profileFixture={data,edits};
        currentUser={username:owner,authUserId:uid};
        userProfiles[owner]=personal;
        userProfiles.qa_visitor={displayName:'Другой пользователь',avatar:personal.avatar};
        userFavorites[owner]={[id]:'Любимые'};
        userAnimeStatuses[owner]={[id]:'Просмотрено','99003':'Смотрю','99004':'Смотрю',
          '99005':'В планах','99006':'В планах','99007':'В планах','99008':'Отложено','99009':'Брошено'};
        komiEpisodeProgress[owner+'_'+id]={index:0,season:1,time:420,duration:1440,updated:Date.now()};
        komiResumeReadyUid=uid;
        _supabase=client;
        window.KomiPremium.setClient(client);
        await window.KomiPremium.refresh(true);
        openProfile(owner);
        await window.KomiPremiumStore.refresh();
      },{owner,uid,id,portrait,cover});
      const profile=page.locator('#profile');
      await profile.getByText('Premium',{exact:true}).waitFor();
      const halo=profile.locator('.komi-profile-avatar-halo');
      assert.equal(await halo.evaluate(el=>getComputedStyle(el).borderColor),'rgb(237, 237, 237)');
      assert.match(await halo.evaluate(el=>getComputedStyle(el).boxShadow),/rgb\(184, 184, 184\).*3px/);
      assert.equal(await halo.evaluate(el=>getComputedStyle(el,'::before').animationName),'none');
      const avatar=profile.locator('.profile-avatar-box'), coverImage=profile.locator('[data-profile-cover] img');
      assert.match(await avatar.getAttribute('src'),/profile\.gif/);
      assert.match(await coverImage.getAttribute('src'),/cover\.gif/);
      assert.equal(await avatar.evaluate(el=>getComputedStyle(el).filter),'none');
      assert.equal(await profile.locator('[data-profile-cover]').evaluate(el=>getComputedStyle(el).filter),'grayscale(1)');
      const wash=profile.locator('.profile-cover-wash');
      assert.equal(await wash.evaluate(el=>getComputedStyle(el).backdropFilter),'blur(24px)');
      const washBounds=await rect(wash), coverBounds=await rect(profile.locator('[data-profile-cover]'));
      assert.ok(['x','y','w','h'].every(k=>Math.abs(washBounds[k]-coverBounds[k])<1),
        JSON.stringify({width,washBounds,coverBounds}));
      assert.equal(await profile.locator('.profile-avatar-frame').getAttribute('data-profile-frame'),'white');
      await profile.locator('.profile-avatar-frame.komi-store-frame-ghoul-seal').waitFor();
      assert.notEqual(await profile.locator('.profile-avatar-frame').evaluate(el=>getComputedStyle(el,'::before').content),'none');
      for(const [name,count,color] of [['Смотрю',2,'rgb(250, 250, 250)'],['Просмотрено',1,'rgb(222, 222, 222)'],['В планах',3,'rgb(188, 188, 188)']]){
        const meter=profile.getByRole('meter',{name:name+' · доля от всех тайтлов в списках'});
        assert.equal(await meter.getAttribute('aria-valuemax'),'8');
        assert.equal(await meter.getAttribute('aria-valuenow'),String(count));
        const paint=await meter.locator('i').evaluate(el=>{
          const css=getComputedStyle(el);
          return [Number(css.getPropertyValue('--profile-insight')),css.backgroundColor];
        });
        assert.deepEqual(paint,[count/8,color]);
      }
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.waitForFunction(()=>!document.querySelector('.profile-avatar-box').src.endsWith('.gif'));
      assert.match(await coverImage.getAttribute('src'),/\.webp/);
      assert.equal(await profile.getByRole('meter').first().locator('i').evaluate(el=>getComputedStyle(el).animationName),'none');
      await page.evaluate(()=>profileFixture.data.komi_premium_media=[]);
      await page.evaluate(()=>KomiPremium.refresh(true));
      await page.emulateMedia({reducedMotion:'no-preference'});
      assert.match(await avatar.getAttribute('src'),/frieren\.webp/);
      const watchTime=profile.locator('[data-profile-field="hours"]');
      await watchTime.filter({hasText:/^4 ч 28 мин$/}).waitFor();
      assert.equal(await watchTime.innerText(),'4 ч 28 мин');
      assert.equal(await profile.getByRole('heading',{name:'Любимые аниме'}).isVisible(),true);
      assert.equal(await profile.getByRole('heading',{name:'Недавнее'}).isVisible(),true);
      const [banner,frame,name,tools,nav,stats]=await Promise.all([
        rect(profile.locator('.profile-cover')),rect(profile.locator('.profile-avatar-frame')),rect(profile.locator('.profile-name-row')),
        rect(profile.locator('.profile-hero-tools')),rect(profile.locator('.profile-navigation-shell')),rect(profile.locator('.profile-summary'))
      ]);
      if(!(frame.x>=banner.x&&frame.r<=name.x+1&&frame.y<banner.b&&frame.b>banner.b&&name.y>=banner.b)){
        const styles=await profile.locator('.profile-header-card').evaluate(root=>[root,...root.children].map(el=>{
          const css=getComputedStyle(el),box=el.getBoundingClientRect();
          return [el.className,css.display,css.position,css.gridArea,css.gridTemplateColumns,css.gridTemplateAreas,box.x,box.width];
        }));
        assert.fail(JSON.stringify({width,banner,frame,name,styles}));
      }
      assert.ok(stats.b<=nav.y+1,JSON.stringify({width,nav,stats}));
      assert.equal(await profile.locator('.profile-premium-tabs').evaluate(el=>getComputedStyle(el).flexDirection),'row');
      assert.ok(width>=1024? tools.x>=name.x&&Math.abs(tools.y-name.y)<10 : tools.y>=name.b-1,JSON.stringify({width,name,tools}));
      await noOverflow(page);
      await capture(page,'profile',width);
      await page.evaluate(()=>{
        document.documentElement.style.fontSize='125%';
        userProfiles[currentUser.username].displayName='ДлинноеИмяБезПробелов'.repeat(3);
        render();
      });
      await noOverflow(page);
      const edit=profile.getByRole('button',{name:'Редактировать'});
      await edit.focus();
      assert.equal(await edit.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
      await page.keyboard.press('Enter');
      assert.equal(await page.locator('#newDisplayName').evaluate(el=>el===document.activeElement),true);
      if(width===390){
        await page.locator('#newDisplayName').fill('Сохранённое имя');
        await profile.locator('#profile-settings').getByRole('button',{name:'Сохранить',exact:true}).click();
        await profile.getByRole('heading',{name:'Сохранённое имя',exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>profileFixture.edits.length),1);
        await profile.getByRole('button',{name:'Как видят другие'}).click();
        await profile.getByRole('button',{name:'Выйти из предпросмотра'}).waitFor();
        assert.equal(await edit.count(),0);
        assert.equal(await profile.getByRole('heading',{name:'Недавнее'}).count(),0);
        await profile.getByRole('button',{name:'Выйти из предпросмотра'}).click();
        await profile.getByRole('button',{name:'История',exact:true}).click();
        await profile.getByRole('heading',{name:'История просмотра'}).waitFor();
        await page.evaluate(()=>openProfile('qa_visitor'));
        assert.equal(await profile.getByRole('meter').count(),0);
        assert.equal(await halo.evaluate(el=>getComputedStyle(el).borderColor),'rgb(184, 184, 184)');
        assert.equal(await halo.evaluate(el=>getComputedStyle(el).boxShadow),'none');
        assert.equal(await profile.locator('[data-profile-edit],[data-profile-share],[data-profile-preview-toggle]').count(),0);
        assert.equal(await profile.getByRole('heading',{name:'Любимые аниме'}).count(),0);
        assert.equal(await profile.getByRole('heading',{name:'Недавнее'}).count(),0);
      }
      await page.close();
    }
  }finally{await browser.close();}
});
