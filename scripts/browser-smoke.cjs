const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.KOMI_TEST_URL || 'https://komi-six.vercel.app/';
const output = path.resolve('browser-test-results');
fs.mkdirSync(output, { recursive: true });
function measureHomeGenres() {
  const section = document.querySelector('.komi-home-discovery .komi-home-genres-section');
  const moods = section?.querySelector('.komi-moods');
  const cards = [...(moods?.querySelectorAll('.komi-mood-card') || [])];
  if (!moods || cards.length !== 8) return { ok:false, cards:cards.length };
  const sectionBox = section.getBoundingClientRect();
  const moodsBox = moods.getBoundingClientRect();
  const boxes = cards.map(card => card.getBoundingClientRect());
  const columns = innerWidth >= 1024 ? 4 : 2;
  const style = getComputedStyle(section);
  const px = name => parseFloat(style.getPropertyValue(name)) || 0;
  const left = sectionBox.left + px('border-left-width') + px('padding-left');
  const right = sectionBox.right - px('border-right-width') - px('padding-right');
  const alignedEdges = Math.abs(moodsBox.left - left) <= 2 && Math.abs(moodsBox.right - right) <= 2;
  const wideCards = boxes.every(box => box.width >= sectionBox.width / columns * .7);
  const sameRow = boxes.slice(0,columns).every(box => Math.abs(box.top-boxes[0].top)<=3);
  const secondRow = boxes[columns].top >= boxes[0].bottom-3;
  const routeLinks = cards.every(card => card.tagName==='A' && new URL(card.href).pathname==='/catalog' &&
    new URL(card.href).searchParams.get('genre')===card.dataset.komiMoodGenre);
  const noCatalogControls = !document.querySelector('.komi-home-storefront .komi-catalog-tools, #komiCatalogGrid');
  const noOverflow = document.documentElement.scrollWidth<=innerWidth+2;
  return {ok:alignedEdges&&wideCards&&sameRow&&secondRow&&routeLinks&&noCatalogControls&&noOverflow,
    alignedEdges,wideCards,sameRow,secondRow,routeLinks,noCatalogControls,noOverflow};
}
function measureCatalogLayout() {
  const catalog=document.getElementById('catalog');
  const rect=selector=>document.querySelector(selector)?.getBoundingClientRect();
  const header=rect('.komi-hub-overlay');
  const heading=rect('#komiFullCatalogTitle');
  const search=rect('#catalog .komi-catalog-search');
  const chips=rect('#catalog .komi-catalog-quick-chips');
  const sheet=rect('#komiCatalogMobileFilters');
  const basic=rect('#catalog .komi-catalog-basic');
  const card=rect('#komiCatalogGrid .komi-catalog-card');
  const desktop=innerWidth>=768;
  const mastheadFixed=getComputedStyle(document.querySelector('#komiMasthead')).position==='fixed';
  const headingFits=mastheadFixed && heading.top>=header.bottom-2 && heading.bottom<=search.top+2;
  const controlsFit=desktop
    ? !!basic?.height && !sheet?.height && chips.bottom<=basic.top+3
    : !!sheet?.height && sheet.height>=44 && !basic?.height && search.right<=sheet.left+1;
  const visibleChips=chips.height>0 && search.bottom<=chips.top+3 &&
    catalog.querySelectorAll('.komi-catalog-quick-chips button').length>=4;
  const compactGrid=!!card && card.top>=chips.bottom-3 && card.top<innerHeight/2;
  const oneCount=document.querySelectorAll('#komiCatalogCount').length===1;
  const noOverflow=document.documentElement.scrollWidth<=innerWidth+2;
  return {ok:headingFits&&controlsFit&&visibleChips&&compactGrid&&oneCount&&noOverflow,
    mastheadFixed,headingFits,controlsFit,visibleChips,compactGrid,oneCount,noOverflow};
}
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.KOMI_CHROME ? {executablePath:process.env.KOMI_CHROME} : {}) });
  const results = [];
  for (const width of [1440, 768, 390, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let response;
    try {
      response = await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 45000 });
      // Loading text is not evidence that the catalogue loaded successfully.
      await page.waitForFunction(() => typeof catalogInitialLoadComplete !== 'undefined' && catalogInitialLoadComplete, null, {timeout:45000});
      await page.waitForSelector('.komi-home-discovery .komi-home-genres-section .komi-mood-card', {timeout:45000});
      const state = await page.evaluate(() => ({
        title: document.title,
        description: document.querySelector('meta[name="description"]')?.content || '',
        mainText: (() => { const main=document.querySelector('main') || document.getElementById('mainContainer'); return (main?.innerText?.trim() || main?.textContent?.trim() || '').slice(0,300); })(),
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
        firstShelfVisible: getComputedStyle(document.querySelector('.komi-home-popular')).contentVisibility === 'visible',
        googleButton: !!document.querySelector('.komi-google-btn'),
        loginForm: !!document.querySelector('#loginFormContainer'),
        registrationForm: !!document.querySelector('#registerFormContainer'),
      }));
      await page.locator('.komi-home-discovery .komi-home-genres-section').scrollIntoViewIfNeeded();
      const genreLayout = await page.evaluate(measureHomeGenres);
      await page.evaluate(() => navigate('catalog'));
      await page.waitForSelector('#komiCatalogGrid .komi-catalog-card');
      const catalogLayout = await page.evaluate(measureCatalogLayout);
      await page.evaluate(() => navigate('home'));
      await page.waitForSelector('.komi-home-discovery .komi-home-genres-section .komi-mood-card');
      const result = { width, status: response?.status(), ...state, genreLayout, catalogLayout, errors };
      results.push(result);
      // Exercise the real auth UI without creating test users or sending credentials.
      const authChecks = await page.evaluate(() => {
        const result = {};
        result.authModal = !!document.getElementById('authModal');
        result.login = !!document.getElementById('loginUsername') && !!document.getElementById('loginPassword');
        result.register = !!document.getElementById('regUsername') && !!document.getElementById('regEmail') && !!document.getElementById('regPassword');
        result.authFunctions = typeof openAuthModal === 'function' && typeof switchAuthTab === 'function';
        if (result.authFunctions && result.authModal) {
          openAuthModal('register');
          result.registerVisible = document.getElementById('authModal').classList.contains('active')
            && document.getElementById('registerFormContainer').style.display !== 'none';
          switchAuthTab('login');
          result.loginVisible = document.getElementById('loginFormContainer').style.display !== 'none';
          closeAuthModal();
          result.modalCloses = !document.getElementById('authModal').classList.contains('active');
        }
        return result;
      });
      result.authChecks = authChecks;
      if (!genreLayout.ok) { console.error('FAIL genre layout', genreLayout); process.exitCode = 1; }
      if (!catalogLayout.ok) { console.error('FAIL catalog layout', catalogLayout); process.exitCode = 1; }
      if (Object.values(authChecks).some(value => value !== true)) {
        console.error('FAIL auth UI', authChecks);
        process.exitCode = 1;
      }
      await page.screenshot({ path: path.join(output, 'komi-' + width + '.png'), fullPage: true });
      if (!response?.ok() || !state.mainText.trim() || !state.firstShelfVisible || state.horizontalOverflow || errors.length) {
        console.error('FAIL', result);
        process.exitCode = 1;
      } else console.log('PASS', result);
    } catch (e) {
      results.push({ width, error: e.message, errors });
      console.error('FAIL', width, e.message);
      process.exitCode = 1;
    } finally { await page.close(); }
  }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
  await browser.close();
})().catch(e => { console.error(e); process.exitCode = 1; });
