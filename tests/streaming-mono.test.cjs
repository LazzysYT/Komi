'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {posterEpisodeLabel}=require('../player-core');
const {safeCard}=require('../komi-home-snapshot');
const releases=require('../home-release-shelves');

test('available episode numbers are distinct from totals and release formats',()=>{
  const label=anime=>posterEpisodeLabel(anime,'101');
  assert.equal(label({lastEpisodeNumber:88,episodeCount:6}),'Серия 88');
  assert.equal(label({last_episode_number:'10'}),'Серия 10');
  assert.equal(label({lastEpisode:113}),'Серия 113');
  assert.equal(label({episodesAired:7,episodes:12}),'7 / 12');
  assert.equal(label({episodeCount:12}),'12 сер.');
  assert.equal(label({lastEpisodeNumber:[3],type:'ova'}),'OVA');
  assert.equal(label({type:'movie',episodeCount:1}),'Фильм');
  assert.equal(label({type:'tv',lastEpisodeNumber:'<img>'}),'TV');
});

test('cached cards keep the same badge and link as the public feed',()=>{
  const row=safeCard({id:'101',episodesAired:7,episodes:12});
  assert.equal(posterEpisodeLabel(safeCard(row),'101'),'7 / 12');
  const now=Date.now();
  const item=safeCard({id:'101',lastEpisode:88,episodeCount:88,syncStatus:'synced',lastEpisodeAddedAt:new Date(now-10000).toISOString()});
  const [entry]=releases.selectRecent([item],{now});
  assert.equal(entry.number,88);
  assert.equal(entry.href,'/anime/101?episode=88#player');
  assert.equal(releases.selectRecent([{...item,lastEpisodeNumber:undefined}],{now}).length,0);
});
