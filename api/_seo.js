'use strict';
// Public-only Supabase read client for indexable pages. Never use a service-role key here.
const SOURCE = process.env.KOMI_PUBLIC_SUPABASE_URL || 'https://xebglnnpoutmdcgukbxf.supabase.co';
const KEY = process.env.KOMI_PUBLIC_SUPABASE_KEY || 'sb_publishable_SzKz649coUbxHWXjQfdSXQ_GGzzbHrs';
const CANONICAL = 'https://komianime.online';
function html(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, ch =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function safeImage(input) {
  const s = String(input || '');
  try { const url = new URL(s); return url.protocol === 'https:' ? url.href : '/anime-artwork.svg'; }
  catch { return '/anime-artwork.svg'; }
}
function plainText(input) {
  return String(input || '').replace(/<[^>]*>/g, ' ').replace(/\[[^\]]+\]/g,' ')
    .replace(/https?:\/\/\S+/gi,' ').replace(/\s+/g,' ').trim();
}
async function read(table, search, {timeoutMs=12000,parse=response=>response.json()} = {}) {
  const url = new URL('/rest/v1/' + table, SOURCE);
  for (const [key, value] of Object.entries(search)) url.searchParams.set(key, String(value));
  const response = await fetch(url, {
    headers: { apikey: KEY, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error('Catalog upstream failed (' + response.status + ')');
  const rows = await parse(response);
  if (!Array.isArray(rows)) throw new Error('Invalid catalog response');
  return rows;
}
function send(res, status, type, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', status === 200 ? 'public, s-maxage=1800, stale-while-revalidate=86400' : 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(body);
}
function sendCatalogUnavailable(req, res, section) {
  const title = section === 'anime' ? 'Страница аниме временно недоступна' : 'Основной каталог временно недоступен';
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Retry-After', '120');
  const body = req.method === 'HEAD' ? '' : `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${title} | KomiAnime</title>
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;padding:clamp(16px,5vw,40px);background:#09090d;color:#fafafa;font:16px/1.55 system-ui,sans-serif}
main{max-width:34rem;margin:10vh auto 0;padding:clamp(18px,5vw,36px);background:#111116;border:1px solid rgba(255,255,255,.08);border-radius:18px}
small,p{color:#c3c3cc}h1{font-size:clamp(24px,5vw,36px);line-height:1.2;margin:.55em 0}nav{display:flex;flex-wrap:wrap;gap:12px;margin-top:24px}
a{color:inherit;padding:10px 14px;display:inline-flex;align-items:center;min-height:44px;border-radius:8px}a:first-child{background:#fafafa;color:#09090d;text-decoration:none;font-weight:700}a:focus-visible{outline:2px solid #fafafa;outline-offset:3px}
</style></head><body>
<main><small>KomiAnime</small><h1>${title}</h1>
<p>Пока основной каталог недоступен, искать аниме и смотреть информацию о тайтлах можно в резервном каталоге. Вход и просмотр серий там недоступны.</p>
<nav aria-label="Куда перейти"><a href="/catalog-reserve/">Открыть резервный каталог</a><a href="/">На главную</a></nav>
</main></body></html>`;
  return send(res, 503, 'text/html; charset=utf-8', body);
}
module.exports = { SOURCE, CANONICAL, html, safeImage, plainText, read, send, sendCatalogUnavailable };
