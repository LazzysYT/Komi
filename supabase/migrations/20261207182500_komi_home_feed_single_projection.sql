-- Keep the same public RPC and its grants. Only replace the read query.
-- No indexes, tables, grants or records are changed.
begin;
set local lock_timeout = '1500ms';
set local statement_timeout = '8s';
create or replace function public.komi_public_home_feed_v1(p_year integer)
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
 ), memberships as materialized (
   select s.shikimori_id,array_agg(s.shelf) as shelves from selected s group by s.shikimori_id
 ), cards as materialized (
   -- Read one base row after the pre-limit and extract all card fields once.
   -- Do not expand the public JSON view's full projection for every key and shelf.
   select a.shikimori_id,m.shelves,a.sync_status,a.komi_main_episode_count,a.komi_extra_episode_count,d.*,
    jsonb_build_object('year',d.year,'airedOn',d."airedOn",'aired_on',d.aired_on,'airDate',d."airDate") as dates
   from memberships m join public.anime_catalog a on a.shikimori_id=m.shikimori_id
   cross join lateral jsonb_to_record(a.data) as d(
    title text,"originalTitle" text,poster text,banner text,year text,
    "airedOn" text,aired_on text,"airDate" text,type text,kind text,"shikiRating" text,
    "lastEpisodeAddedAt" text,"lastEpisodeNumber" text,"lastEpisodeSeason" text,
    "komiCvhSourceChecked" jsonb,"nextEpisodeAt" text,next_episode_at text,"nextEpisodeDate" text,
    "nextEpisodeNumber" text,"scheduleSource" text,episodes jsonb
   )
 ), payloads as materialized (
   select c.shikimori_id,c.shelves,jsonb_build_object(
    'id',c.shikimori_id::text,'shikimoriId',c.shikimori_id,
    'title',left(c.title,240),'originalTitle',left(c."originalTitle",240),
    'poster',left(c.poster,2048),'banner',left(c.banner,2048),
    'year',komi_home_internal.year_key(c.dates),'airedOn',komi_home_internal.aired(c.dates),
    'type',left(coalesce(c.type,c.kind),24),'shikiRating',left(c."shikiRating",64),
    'lastEpisodeAddedAt',left(c."lastEpisodeAddedAt",50),
    'lastEpisodeNumber',left(c."lastEpisodeNumber",8),'lastEpisodeSeason',left(c."lastEpisodeSeason",8),
    'episodeCount',case when jsonb_typeof(c.episodes)='array' then jsonb_array_length(c.episodes) else 0 end,
    'syncStatus',c.sync_status,'mainEpisodeCount',c.komi_main_episode_count,'extraEpisodeCount',c.komi_extra_episode_count,
    'komiCvhSourceChecked',c."komiCvhSourceChecked"='true'::jsonb,
    'nextEpisodeAt',left(coalesce(nullif(c."nextEpisodeAt",''),nullif(c.next_episode_at,''),c."nextEpisodeDate"),50),
    'nextEpisodeNumber',left(c."nextEpisodeNumber",8),'scheduleSource',left(c."scheduleSource",80)
   ) as data from cards c
 )
 select p.shikimori_id,s.shelf,p.data from payloads p cross join lateral unnest(p.shelves) s(shelf)
 order by p.shikimori_id,s.shelf
$$;
commit;
