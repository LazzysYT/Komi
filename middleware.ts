import { next, rewrite } from '@vercel/functions';

// Static files take precedence over vercel.json rewrites, including /index.html at /.
export const config = { matcher: ['/', '/index.html', '/premium.html'] };

export default function middleware(request: Request) {
  if (!/(?:^|;\s*)komi_lang=uk(?:;|$)/.test(request.headers.get('cookie') || '')) return next();
  const target = new URL(request.url);
  if (target.pathname === '/' || target.pathname === '/index.html') target.pathname = '/uk-index.html';
  else if (target.pathname === '/premium.html') target.pathname = '/uk-premium.html';
  else return next();
  return rewrite(target);
}
