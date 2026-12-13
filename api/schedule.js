'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {html, send} = require('./_seo');
const {metadata} = require('../komi-page-meta');
const {renderScheduleShell} = require('../home-release-shelves');

let page;
function schedulePage() {
  const meta = metadata('schedule', '/schedule', '');
  const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const main = /(<main\s+id="mainContainer"[^>]*>)[\s\S]*?(<\/main>)/i;
  if (!main.test(source)) throw new Error('Schedule app shell is unavailable');
  let output = source.replace(main, (_all, open, close) => open + renderScheduleShell() + close)
    .replace(/<title>[\s\S]*?<\/title>/i, '<title>' + html(meta.title) + '</title>')
    .replace(/<link rel="canonical"[^>]*>/i, '<link rel="canonical" href="' + html(meta.canonical) + '">');
  const fields = {description:meta.description, robots:meta.robots, 'og:title':meta.title,
    'og:description':meta.description, 'og:url':meta.canonical,
    'twitter:title':meta.title, 'twitter:description':meta.description};
  for (const [name, value] of Object.entries(fields)) {
    output = output.replace(new RegExp('(<meta (?:name|property)="' + name + '" content=")[^"]*"'),
      (_all, prefix) => prefix + html(value) + '"');
  }
  return output.replace('</head>', '<noscript><style>[data-schedule-status]{display:none}</style></noscript>\n</head>');
}

module.exports = function schedule(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return send(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed');
  }
  page ||= schedulePage();
  return require('./_locale').sendPage(req,res,200,'text/html; charset=utf-8', req.method === 'HEAD' ? '' : page);
};
