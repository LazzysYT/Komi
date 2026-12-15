import { next, rewrite } from '@vercel/functions';

// Static files take precedence over vercel.json rewrites, including /index.html at /.
export const config = { matcher: ['/', '/index.html', '/premium.html'] };

export default function middleware(request: Request) {
  const target = new URL(request.url);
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
