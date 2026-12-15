const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8') + '\n' + fs.readFileSync(path.join(__dirname,'../app-main.js'),'utf8');
const migration=fs.readFileSync(path.join(root,'supabase/migrations/20261111155000_secure_catalog_admin_and_legacy.sql'),'utf8');
const config=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8'));
function mockResponse(){
  return {statusCode:200,headers:{},body:'',setHeader(k,v){this.headers[k]=v},end(s){this.body=s||''}};
}
test('initial DOM exposes real crawlable anime card links without JS',()=>{
  const main=html.split('<main id="mainContainer">')[1].split('</main>')[0];
  const cards=[...main.matchAll(/<a class="komi-discovery-card komi-seo-card" href="\/anime\/([0-9]+)"/g)];
  assert.ok(cards.length>0&&cards.length<=12,'Compact SEO recommendations missing from original HTML');
  assert.equal(new Set(cards.map(x=>x[1])).size,cards.length,'duplicate anime IDs');
  assert.match(main,/href="\/catalog"/);
  const genres=[...main.matchAll(/<a class="komi-home-filter-pill" href="([^"]+)" data-komi-mood-genre="([^"]+)"/g)];
  assert.ok(genres.length>0,'Genre navigation must work as native links');
  for(const [,href,genre] of genres) assert.equal(new URL(href,'https://komianime.online').searchParams.get('genre'),genre);
  assert.match(html,/function komiMaybeOpenSeoAnime\(\)/);
});
test('Vercel rewrites and sitemap discovery are defined',()=>{
  assert.ok(config.rewrites.some(r=>r.source==='/anime/:id'&&r.destination.includes('/api/anime')));
  assert.ok(config.rewrites.some(r=>r.source==='/sitemap.xml'&&r.destination==='/api/sitemap'));
  assert.match(fs.readFileSync(path.join(root,'robots.txt'),'utf8'),/Sitemap: https:\/\/komianime\.online\/sitemap\.xml/);
});
test('public/legacy writes are revoked and admin membership is not assignable by nickname',()=>{
  assert.match(migration,/revoke insert, update, delete, truncate, trigger, references on public\.animes from anon, authenticated/i);
  assert.match(migration,/grant execute on function public\.komi_is_admin\(\) to authenticated/i);
  assert.match(migration,/revoke all on table public\.komi_admin_members from public, anon, authenticated/i);
  assert.match(migration,/with check \(\(select public\.komi_is_admin\(\)\)\)/i);
  assert.doesNotMatch(html,/const adminList = \[\]/);
  assert.match(html,/await requireServerAdmin\(\)/);
  assert.match(html,/\.from\('anime_catalog'\)/);
  assert.doesNotMatch(html,/\.from\('animes'\)\.upsert\(\{ id: 1/);
});
test('anime SEO handler validates IDs and escapes catalog text',async()=>{
  const handle=require('../api/anime.js');
  const bad=mockResponse();
  await handle({method:'GET',query:{id:'abc'}},bad);
  assert.equal(bad.statusCode,404);
  const previous=global.fetch;
  global.fetch=async(url)=>({
    ok:true,status:200,json:async()=>[{
      shikimori_id:42,
      data:{title:'<img src=x onerror=alert(1)>',desc:'<script>alert(2)</script> Description',
        poster:'javascript:alert(3)',year:'2026',type:'movie',genres:['Drama']}
    }]
  });
  try{
    const res=mockResponse();
    await handle({method:'GET',query:{id:'42'}},res);
    assert.equal(res.statusCode,200);
    assert.match(res.body,/href="https:\/\/komianime\.online\/anime\/42"/);
    assert.doesNotMatch(res.body,/<img src=x onerror=alert/);
    assert.doesNotMatch(res.body,/<script>alert\(2\)<\/script>/);
    assert.doesNotMatch(res.body,/src="javascript:/);
    assert.match(res.body,/application\/ld\+json/);
    assert.match(res.body,/href="\/anime\/42#player"/);
    assert.match(res.body,/src="\/anime-watch-bridge\.js(?:\?v=[\w.-]+)?"/);
    assert.match(res.body,/name="komi-anime-id" content="42"/);
    assert.match(res.body,/href="\/\?anime=42&amp;list=1"/);
    assert.match(res.body,/og:image" content="https:\/\/komianime\.online\/anime-artwork\.svg"/);
  }finally{global.fetch=previous;}
});
test('sitemap lists only canonical public URLs, in stable ID batches without churn dates',async()=>{
  const handle=require('../api/sitemap.js');
  const previous=global.fetch;
  const cursors=[];
  global.fetch=async(input)=>{
    const url=new URL(input);
    assert.equal(url.searchParams.get('select'),'shikimori_id');
    assert.equal(url.searchParams.has('offset'),false);
    const cursor=url.searchParams.get('shikimori_id');
    cursors.push(cursor);
    const rows=cursor==='gt.0' ? Array.from({length:1000},(_,i)=>({shikimori_id:i+1,updated_at:'2026-11-11T00:00:00Z'})):
      [{shikimori_id:1003,updated_at:'2026-11-11T00:00:00Z'}];
    return {ok:true,status:200,json:async()=>rows};
  };
  try{
    const res=mockResponse();
    await handle({method:'GET'},res);
    assert.equal(res.statusCode,200);
    assert.deepEqual(cursors,['gt.0','gt.1000']);
    assert.match(res.body,/<urlset/);
    assert.equal((res.body.match(/<loc>/g)||[]).length,1005);
    assert.match(res.body,/<loc>https:\/\/komianime\.online\/anime\/1003<\/loc>/);
    assert.doesNotMatch(res.body,/<lastmod>|\/profile|\/shop|vercel\.app/);
    const head=mockResponse();
    await handle({method:'HEAD'},head);
    assert.equal(head.statusCode,200);
    assert.equal(head.headers['Content-Type'],'application/xml; charset=utf-8');
    assert.equal(head.body,'');
  }finally{global.fetch=previous;}
});

test('sitemap never publishes a partial index on an upstream failure',async()=>{
  const handle=require('../api/sitemap.js');
  const previous=global.fetch;
  global.fetch=async(url)=>{
    const cursor=new URL(url).searchParams.get('shikimori_id');
    return cursor==='gt.0'
      ? {ok:true,status:200,json:async()=>Array.from({length:1000},(_,i)=>({shikimori_id:i+1}))}
      : {ok:false,status:503};
  };
  try {
    const res=mockResponse();
    await handle({method:'GET'},res);
    assert.equal(res.statusCode,503);
    assert.equal(res.headers['Cache-Control'],'no-store');
    assert.equal(res.headers['Retry-After'],'120');
    assert.doesNotMatch(res.body,/<urlset/);
  } finally {global.fetch=previous;}
});

test('exact episode share gets its own preview while the anime card owns the canonical URL', async () => {
  const handle = require('../api/anime');
  const previous = global.fetch;
  global.fetch = async () => ({
    ok:true, status:200, json:async () => [{
      shikimori_id:42,
      data:{title:'Тест', originalTitle:'Original', aired_on:'2026-10-01', studio:'Studio', durationMinutes:24,
        desc:'Союзники , друзья и враги.', status:'released', episodes:[
          {season:1,number:1,sources:{AniDUB:'https://kodikplayer.com/episode/1'}},
          {season:1,number:2,sources:{'Субтитры Crunchyroll':'https://cvh.example/embed/2'}}
        ]}
    }]
  });
  try {
    const res = mockResponse();
    await handle({method:'GET',query:{id:'42',season:'1',episode:'2'}},res);
    assert.equal(res.statusCode,200);
    assert.match(res.body, /<title>Тест — серия 2 — KomiAnime<\/title>/);
    assert.match(res.body, /rel="canonical" href="https:\/\/komianime\.online\/anime\/42"/);
    assert.match(res.body, /property="og:url" content="https:\/\/komianime\.online\/anime\/42\?season=1&amp;episode=2#player"/);
    assert.match(res.body, /<dl class="komi-title-bento"[^>]*>[\s\S]*?<dt>Студия<\/dt>\s*<dd>Studio<\/dd>/);
    assert.match(res.body, /Союзники, друзья и враги/);
    assert.match(res.body, /Доступные серии/);
    const json = JSON.parse(res.body.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
    const nodes = json['@graph'];
    const breadcrumbs = nodes.find(node=>node['@type']==='BreadcrumbList');
    const entity = nodes.find(node=>node['@type']==='TVSeries');
    assert.deepEqual(breadcrumbs.itemListElement.map(item=>[item.position,item.item]),[
      [1,'https://komianime.online/'],[2,'https://komianime.online/catalog'],[3,'https://komianime.online/anime/42']
    ]);
    assert.equal(entity.alternateName,'Original');
    assert.equal(entity.datePublished,'2026');
    assert.match(res.body, /aria-label="Путь к странице"><a href="\/">Главная<\/a>.*<a href="\/catalog">Каталог аниме<\/a>.*aria-current="page">Тест/);

  } finally { global.fetch = previous; }
});

test('non-canonical hosts use noindex header without affecting the primary domain',()=>{
  const noindex = config.headers.find(rule =>
    rule.headers?.some(h => h.key.toLowerCase() === 'x-robots-tag'));
  assert.ok(noindex,'Missing mirror noindex rule');
  assert.ok(noindex.missing?.some(v => v.type === 'host' && /komianime/.test(v.value)));
  assert.match(JSON.stringify(noindex.headers),/noindex/);
});
