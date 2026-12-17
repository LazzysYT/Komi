const {test} = require('node:test');
const assert = require('node:assert/strict');
const enabled = require('../api/_home-feed-enabled');

test('only preview defaults to the compact public feed and explicit overrides win', () => {
  for (const VERCEL_ENV of [undefined, 'development', 'production', 'preview']) {
    assert.equal(enabled({VERCEL_ENV}), VERCEL_ENV === 'preview');
    assert.equal(enabled({VERCEL_ENV, KOMI_HOME_FEED_ENABLED:'0'}), false);
    assert.equal(enabled({VERCEL_ENV, KOMI_HOME_FEED_ENABLED:'1'}), true);
  }
});
