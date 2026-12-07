'use strict';
// Test deployment only. No production route, live Supabase query or auth data.
const isLab = () => process.env.VERCEL_ENV === 'preview' &&
  process.env.VERCEL_GIT_COMMIT_REF === 'test/bounded-home-feed';
module.exports = (req,res) => {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  if (!isLab()) {res.statusCode=404;res.end();return;}
  if (req.method!=='GET') {res.statusCode=405;res.setHeader('Allow','GET');res.end();return;}
  const feed = require('../experiments/home-preview-data.json');
  const age=Date.now()-feed.issuedAt;
  if (age<0||age>2*60*60*1000) {res.statusCode=503;res.end();return;}
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.end(JSON.stringify(feed));
};
