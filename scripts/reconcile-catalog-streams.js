'use strict';

void import('./sync-anime-streams.mjs').then(({runAnimeStreamsCli}) =>
  runAnimeStreamsCli(['--missing-catalog']));
