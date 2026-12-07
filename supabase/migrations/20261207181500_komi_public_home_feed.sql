-- Additive read path: no catalog or account rows are rewritten.
-- The public catalog RLS remains in force. Lock quickly or fail and retry later.
begin;
set local lock_timeout = '1500ms';
set local statement_timeout = '8s';
set local transaction_timeout = '12s';

create schema if not exists komi_home_internal;
revoke all on schema komi_home_internal from public;
grant usage on schema komi_home_internal to anon, authenticated, service_role;

-- Canonical fixed-width UTC text, compared using C collation. Unlike casting a
-- generic timestamptz, this does not depend on DateStyle or session timezone.
create function komi_home_internal.utc_key(value text)
returns text language sql immutable strict parallel safe set search_path='' as $$
 select case when value collate "C" ~ '^(19|20)[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.][0-9]{1,3})?Z$'
  then left(value,19)||'.'||rpad(case when length(value)>20 then substring(value from 21 for length(value)-21) else '' end,3,'0')||'Z'
 end
$$;

create function komi_home_internal.aired(data jsonb)
returns text language sql immutable strict parallel safe set search_path='' as $$
 select substring(coalesce(data->>'airedOn',data->>'aired_on',data->>'airDate') from '^[0-9]{4}-[0-9]{2}')
$$;

create function komi_home_internal.year_key(data jsonb)
returns integer language sql immutable strict parallel safe set search_path='' as $$
 select coalesce(nullif(case when btrim(data->>'year') ~ '^[0-9]{4}$' then (data->>'year')::integer end,0),
 nullif(left(komi_home_internal.aired(data),4)::integer,0),0)
$$;

create function komi_home_internal.quarter_key(data jsonb)
returns integer language sql immutable strict parallel safe set search_path='' as $$
 select case when left(komi_home_internal.aired(data),4)::integer=komi_home_internal.year_key(data)
  and right(komi_home_internal.aired(data),2) between '01' and '12'
 then (right(komi_home_internal.aired(data),2)::integer + 2)/3 else 0 end
$$;

create function komi_home_internal.score_key(data jsonb)
returns double precision language sql immutable strict parallel safe set search_path='' as $$
 select case when btrim(data->>'shikiRating') ~ '^[+-]?([0-9]{1,16}([.][0-9]{0,32})?|[.][0-9]{1,32})$'
 then (data->>'shikiRating')::double precision else 0 end
$$;

create function komi_home_internal.next_key(data jsonb)
returns text language sql immutable strict parallel safe set search_path='' as $$
 select komi_home_internal.utc_key(coalesce(nullif(data->>'nextEpisodeAt',''),nullif(data->>'next_episode_at',''),data->>'nextEpisodeDate'))
$$;
revoke execute on all functions in schema komi_home_internal from public;
grant execute on all functions in schema komi_home_internal to anon, authenticated, service_role;

create index komi_home_recent_v1 on public.anime_catalog
 ((komi_home_internal.utc_key(data->>'lastEpisodeAddedAt') collate "C") desc, shikimori_id)
 where sync_status='synced' and (data->>'lastEpisodeNumber') ~ '^[1-9][0-9]{0,4}$'
   and komi_home_internal.utc_key(data->>'lastEpisodeAddedAt') is not null;
create index komi_home_ranked_v1 on public.anime_catalog
 ((komi_home_internal.year_key(data)),(komi_home_internal.quarter_key(data)) desc,(komi_home_internal.score_key(data)) desc,shikimori_id)
 where komi_home_internal.score_key(data)>0 and komi_home_internal.score_key(data)<=10;
create index komi_home_fallback_v1 on public.anime_catalog
 ((komi_home_internal.score_key(data)) desc,shikimori_id)
 where komi_home_internal.score_key(data)>0 and komi_home_internal.score_key(data)<=10;
create index komi_home_upcoming_v1 on public.anime_catalog
 ((komi_home_internal.next_key(data) collate "C"),shikimori_id)
 where komi_home_internal.next_key(data) is not null;

-- Joining after indexed limits preserves row-level security without ranking
-- the whole public catalogue in the response path. No caller-chosen time window.
create function public.komi_public_home_feed_v1(p_year integer)
returns table(shikimori_id bigint, shelf text, data jsonb)
language sql stable security invoker set search_path='' as $$
 with clock as materialized (
   select statement_timestamp() at time zone 'UTC' as now
 ), vars as materialized (
   select to_char(now,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as hi,
          to_char(now-interval '14 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as old,
          to_char(now+interval '14 days','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as future,
          case when abs(p_year::bigint-extract(year from now)::bigint)<=1 then p_year
               else extract(year from now)::int end as year
   from clock
 ), recent as materialized (
   select a.shikimori_id from public.anime_catalog a
   where a.sync_status='synced' and (a.data->>'lastEpisodeNumber') ~ '^[1-9][0-9]{0,4}$'
     and komi_home_internal.utc_key(a.data->>'lastEpisodeAddedAt') is not null
     and (komi_home_internal.utc_key(a.data->>'lastEpisodeAddedAt') collate "C")
         between ((select old from vars) collate "C") and ((select hi from vars) collate "C")
     and case when jsonb_typeof(a.data->'episodes')='array' then jsonb_array_length(a.data->'episodes')>0 else false end
     and (a.shikimori_id<>60566 or
          (a.data->'komiCvhSourceChecked'='true'::jsonb and (a.komi_main_episode_count>0 or a.komi_extra_episode_count>0)))
   order by komi_home_internal.utc_key(a.data->>'lastEpisodeAddedAt') collate "C" desc,a.shikimori_id limit 8
 ), season as materialized (
   select a.shikimori_id from public.anime_catalog a
   where komi_home_internal.year_key(a.data)=(select year from vars)
     and komi_home_internal.score_key(a.data)>0 and komi_home_internal.score_key(a.data)<=10
   order by komi_home_internal.quarter_key(a.data) desc,komi_home_internal.score_key(a.data) desc,a.shikimori_id limit 20
 ), fallback as materialized (
   select a.shikimori_id from public.anime_catalog a
   where komi_home_internal.year_key(a.data)<>(select year from vars)
     and komi_home_internal.score_key(a.data)>0 and komi_home_internal.score_key(a.data)<=10
   order by komi_home_internal.score_key(a.data) desc,a.shikimori_id
   limit greatest(20-(select count(*) from season),0)
 ), calendar as materialized (
   select a.shikimori_id from public.anime_catalog a
   where komi_home_internal.next_key(a.data) is not null
    and (komi_home_internal.next_key(a.data) collate "C")>((select hi from vars) collate "C")
    and (komi_home_internal.next_key(a.data) collate "C")<=((select future from vars) collate "C")
   order by komi_home_internal.next_key(a.data) collate "C",a.shikimori_id limit 126
 ), selected as (
   select r.shikimori_id,'recent'::text as shelf from recent r
   union all select r.shikimori_id,'ranked' from season r
   union all select r.shikimori_id,'ranked' from fallback r
   union all select r.shikimori_id,'calendar' from calendar r
   union all select a.shikimori_id,'hero' from public.anime_catalog a
     where a.shikimori_id in (61316,61469,61967,60636,59978)
 )
 select c.shikimori_id,s.shelf,jsonb_build_object(
   'id',c.shikimori_id::text,'shikimoriId',c.shikimori_id,
   'title',left(c.data->>'title',240),'originalTitle',left(c.data->>'originalTitle',240),
   'poster',left(c.data->>'poster',2048),'banner',left(c.data->>'banner',2048),
   'year',komi_home_internal.year_key(c.data),'airedOn',komi_home_internal.aired(c.data),
   'type',left(coalesce(c.data->>'type',c.data->>'kind'),24),'shikiRating',komi_home_internal.score_key(c.data),
   'lastEpisodeAddedAt',komi_home_internal.utc_key(c.data->>'lastEpisodeAddedAt'),
   'lastEpisodeNumber',c.data->>'lastEpisodeNumber','lastEpisodeSeason',c.data->>'lastEpisodeSeason',
   'episodeCount',c.data->'episodeCount','syncStatus',c.data->>'syncStatus',
   'mainEpisodeCount',c.data->'mainEpisodeCount','extraEpisodeCount',c.data->'extraEpisodeCount',
   'komiCvhSourceChecked',c.data->'komiCvhSourceChecked',
   'nextEpisodeAt',komi_home_internal.next_key(c.data),'nextEpisodeNumber',c.data->>'nextEpisodeNumber',
   'scheduleSource',left(c.data->>'scheduleSource',80)
 )
 from selected s join public.komi_catalog_cards c on c.shikimori_id=s.shikimori_id
 order by c.shikimori_id,s.shelf
$$;
revoke all on function public.komi_public_home_feed_v1(integer) from public;
grant execute on function public.komi_public_home_feed_v1(integer) to anon, authenticated;
commit;
