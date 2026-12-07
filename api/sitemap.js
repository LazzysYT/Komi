'use strict';
const {CANONICAL,read,send} = require('./_seo');
const PUBLIC_PAGES = ['/', '/catalog', '/about', '/contacts'];
module.exports = async function sitemap(req,res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow','GET, HEAD');
    return send(res,405,'text/plain; charset=utf-8','Method Not Allowed');
  }
  try {
    // The worker's updated_at tracks writes, not significant changes to
    // the public page. Omit lastmod rather than telling crawlers it all changed.
    const entries=PUBLIC_PAGES.map(path=>'<url><loc>'+CANONICAL+path+'</loc></url>');
    const limit=1000;
    let cursor=0;
    while(entries.length<50000) {
      // Page by indexed ID: inserts and deletions before this cursor cannot
      // cause us to skip or repeat unrelated titles as offset pagination can.
      const batch=await read('komi_catalog_cards',{
        select:'shikimori_id',order:'shikimori_id.asc',
        shikimori_id:'gt.'+cursor,limit:Math.min(limit,50000-entries.length)
      });
      for(const row of batch) {
        const id=String(row.shikimori_id);
        if(!/^[1-9][0-9]{0,11}$/.test(id) || Number(id)<=cursor)
          throw new Error('Unexpected sitemap cursor');
        cursor=Number(id);
        entries.push('<url><loc>'+CANONICAL+'/anime/'+id+'</loc></url>');
      }
      if(batch.length<limit) break;
    }
    const xml='<?xml version="1.0" encoding="UTF-8"?>'
     +'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
     +entries.join('')+'</urlset>';
    return send(res,200,'application/xml; charset=utf-8',req.method==='HEAD'?'':xml);
  } catch(e) {
    console.error('SEO sitemap:',e.message);
    res.setHeader('Retry-After', '120');
    return send(res,503,'text/plain; charset=utf-8',req.method==='HEAD'?'':'Sitemap temporarily unavailable');
  }
};
