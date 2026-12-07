-- Isolated experiment only. Not a Supabase migration.
-- Metadata in this table is prevalidated by the test's writer. The write and
-- backfill policy must be designed separately before any production change.
create schema home_feed_lab;
create table home_feed_lab.public_cards (
  id bigint primary key,
  title text not null,
  poster text not null,
  score numeric not null default 0,
  release_year smallint,
  release_quarter smallint not null default 0 check (release_quarter between 0 and 4),
  last_episode_at timestamptz,
  last_episode_number integer check (last_episode_number between 1 and 99999),
  last_episode_season integer check (last_episode_season between 1 and 99999),
  release_verified boolean not null default false,
  visible boolean not null default true,
  excluded_payload text
);
alter table home_feed_lab.public_cards enable row level security;
create policy public_feed on home_feed_lab.public_cards for select to anon using (visible);
grant usage on schema home_feed_lab to anon;
grant select (id,title,poster,score,release_year,release_quarter,last_episode_at,last_episode_number,last_episode_season,release_verified)
  on home_feed_lab.public_cards to anon;
create index recent_home_feed on home_feed_lab.public_cards (last_episode_at desc,id)
  where release_verified and last_episode_number is not null;
create index seasonal_home_feed on home_feed_lab.public_cards (release_year,release_quarter desc,score desc,id)
  where score > 0 and score <= 10;
create index fallback_home_feed on home_feed_lab.public_cards (score desc,id)
  where score > 0 and score <= 10;
