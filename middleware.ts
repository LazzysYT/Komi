import { next, rewrite } from '@vercel/functions';

// Static files take precedence over vercel.json rewrites, including /index.html at /.
export const config = { matcher: [
  '/', '/index.html', '/premium.html', '/uk-index.html', '/uk-premium.html',
  '/admin-security.html', '/profile', '/partners', '/shop', '/collection', '/packs',
  '/catalog', '/schedule', '/anime/:id', '/search', '/login', '/auth', '/friends',
  '/watch-party', '/party', '/anicoin', '/sitemap.xml',
  '/api/home', '/api/home-feed', '/api/catalog', '/api/anime', '/api/schedule', '/api/sitemap'
] };

export default function middleware(request: Request) {
  const target = new URL(request.url);
  // Intercept before locale selection, static files and SSR. Never start the SPA
  // (including session recovery) or send OAuth query parameters to an API.
  if (typeof process !== 'undefined' && process.env.VITE_SUPABASE_READONLY_OFF === 'true') {
    if (target.pathname.startsWith('/api/') || target.pathname === '/sitemap.xml' ||
        !['GET', 'HEAD'].includes(request.method)) {
      return new Response(null, {status: 503, headers: {'Cache-Control':'no-store','Retry-After':'3600'}});
    }
    target.pathname = '/catalog-reserve/index.html';
    target.search = '';
    return rewrite(target, {headers: {'Cache-Control':'private, no-store'}});
  }
  if (!/(?:^|;\s*)komi_lang=uk(?:;|$)/.test(request.headers.get('cookie') || '')) {
    // The filesystem wins before ordinary rewrites. Route the canonical
    // landing page to its optimized SSR shell, but keep legacy query entry
    // points (player, Watch Party, auth, referrals) on the existing shell.
    if (target.pathname === '/' && !target.search && (request.method === 'GET' || request.method === 'HEAD')) {
      target.pathname = '/api/home';
      return rewrite(target);
    }
    return next();
  }
  if (target.pathname === '/' || target.pathname === '/index.html') target.pathname = '/uk-index.html';
  else if (target.pathname === '/premium.html') target.pathname = '/uk-premium.html';
  else return next();
  return rewrite(target);
}
