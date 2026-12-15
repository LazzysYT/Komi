'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {renderDailyHome} = require('../api/home');
const {makeCatalogCritical} = require('../scripts/build-first-paint.cjs');

test('daily home preserves lazy feature styles and player scripts in their original slots', () => {
  const page = renderDailyHome(fs.readFileSync('index.html', 'utf8'));
  const slots = page.match(/<link [^>]*data-komi-route-style-href=[^>]*>/g);
  assert.equal(slots.length, 8);
  for (const name of ['profile', 'watch', 'shop', 'living', 'cosmetics', 'editions', 'comment-design']) {
    assert.ok(slots.some(tag => tag.includes('data-komi-deferred-style="'+name+'"')));
  }
  assert.ok(slots.some(tag => tag.includes('data-komi-collection-style')));
  assert.doesNotMatch(page, /<link rel="stylesheet" href="[^"]+" media="print" data-komi-deferred-style="cosmetics">/);
  assert.equal((page.match(/<script data-komi-watch-module /g) || []).length, 5);
});

test('catalog critical CSS retains shared alternatives and negations', () => {
  const css = makeCatalogCritical(
    '.komi-language-switch>button{height:32px}' +
    '#watchModal .komi-card,#catalog .komi-card{color:white}' +
    '.komi-home-storefront .komi-poster-card{color:red}' +
    ':not(#heroSlider) .komi-card{color:blue}', require('postcss'));
  assert.match(css, /\.komi-language-switch>button/);
  assert.doesNotMatch(css, /watchModal|storefront/);
  assert.match(css, /#catalog .komi-card/);
  assert.match(css, /:not\(#heroSlider\)/);
});
