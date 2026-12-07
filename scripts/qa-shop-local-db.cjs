'use strict';
// Run the existing shop DB scenario against genuine native Supabase Auth.
// Adapt the initialization only; do not rewrite the application's checkout SQL.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const root = path.join(__dirname, '..');
const database = process.env.KOMI_SHOP_QA_DB;
assert.equal(database, 'postgresql://postgres:postgres@127.0.0.1:54322/postgres', 'Refusing non-disposable database');
assert.equal(process.env.KOMI_SHOP_QA_API, 'http://127.0.0.1:54321', 'Refusing non-disposable gateway');
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted', 'Use a fresh GitHub-hosted runner');
const sql = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const fakeAuth = [
  /^create role (?:anon|authenticated) nologin;$/,
  /^create schema auth;$/,
  /^create function auth\.uid\(\) returns uuid language sql stable as \$\$ .* \$\$;$/,
  /^grant usage on schema auth to anon,authenticated;$/,
  /^grant execute on function auth\.uid\(\) to anon,authenticated;$/,
  /^create table auth\.users\(id uuid primary key,deleted_at timestamptz,is_anonymous boolean not null default false\);$/
];
const animated = sql('scripts/animated-shop-db-fixture.sql').split('\n');
let replaced = 0;
const nativeAuthFixture = animated.filter(line => {
  if (!fakeAuth.some(re => re.test(line))) return true;
  ++replaced;
  return false;
}).join('\n');
assert.equal(replaced, 7, 'Unexpected test Auth bootstrap; review fixture before adapting');
const giftMigration = sql('supabase/migrations/20261122060000_anicoin_social_gifts_highlights_reactions_boosters.sql');
const gift = giftMigration.match(/^create or replace function public\.komi_shop_gifts\([\s\S]*?^grant execute on function public\.komi_shop_gifts[^\n]+$/m)?.[0];
assert.ok(gift, 'Canonical gift function used in CI not found');
const wallet = sql('supabase/migrations/202611090004_pause_anicoin_sales.sql');
assert.match(wallet, /^create or replace function public\.komi_anicoin\(/i);
const postFixture = `
alter table public.komi_anicoin_wallets
  add column watch_seconds integer not null default 0 check (watch_seconds between 0 and 1199),
  add column last_pulse_at timestamptz, add column player_session uuid,
  add column equipped text check (equipped in ('viewer','explorer','collector'));
alter table public.komi_anicoin_wallets enable row level security;
alter table public.komi_anicoin_purchases enable row level security;
revoke all on public.komi_anicoin_wallets, public.komi_anicoin_purchases from public, anon, authenticated;
revoke all on schema komi_private from public, anon, authenticated;
alter table public.komi_profiles add column if not exists avatar_url text;
grant select, insert, update on public.komi_anicoin_wallets to service_role;
${wallet}
revoke all on function public.komi_anicoin(text,uuid,integer,text) from public, anon, authenticated;
grant execute on function public.komi_anicoin(text,uuid,integer,text) to authenticated;
notify pgrst, 'reload schema';
`;
const scripts = path.join(root, 'scripts');
const dir = fs.mkdtempSync(path.join(scripts, '.qa-shop-'));
// psql resolves \ir relative to the containing file. Move the adapted file
// into the scripts folder (with an exclusive filename) for identical includes.
const adapted = dir + '.sql', giftPath = path.join(dir, 'gift.sql'), final = path.join(dir, 'after.sql');
try {
  fs.writeFileSync(adapted, nativeAuthFixture, {flag: 'wx'});
  fs.writeFileSync(giftPath, gift, {flag: 'wx'});
  fs.writeFileSync(final, postFixture, {flag: 'wx'});
  const alongside = name => path.join(scripts, name + '-db-fixture.sql');
  const files = [adapted, alongside('shop-amimagazin'), alongside('shop-perks'), giftPath,
    alongside('shop-community'), alongside('shop-profile-editions'), final];
  const result = spawnSync('psql', ['-X', database, '-v', 'ON_ERROR_STOP=1', ...files.flatMap(file => ['-f', file])],
    {stdio: 'inherit', env: {...process.env, PGCONNECT_TIMEOUT: '5'}});
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Canonical Shop SQL sequence failed against native Auth');
} finally {
  for (const file of [adapted, giftPath, final]) fs.rmSync(file, {force: true});
  fs.rmdirSync(dir);
}
