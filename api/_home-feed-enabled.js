'use strict';

// The HTML marker and the endpoint must agree. An explicit rollout
// setting always wins, including the kill switch on protected previews.
module.exports = function homeFeedEnabled(env = process.env) {
  return env.KOMI_HOME_FEED_ENABLED === undefined
    ? env.VERCEL_ENV === 'preview'
    : env.KOMI_HOME_FEED_ENABLED === '1';
};
