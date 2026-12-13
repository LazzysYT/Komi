begin;

create or replace function public.seed_popular_stream_requests(p_featured bigint[] default '{}')
returns table(popular_count bigint,featured_count bigint)
language sql security invoker set search_path='' as $$
  with views as (
    select anime_id,count(*) as viewers
    from public.komi_watch_progress
    where updated_at>=statement_timestamp()-interval '90 days' and position_seconds>0
    group by anime_id
  ), streamed as materialized (
    select anime_id from public.anime_episodes where master_m3u8_url is not null
    union
    select shikimori_id from public.anime_episodes where master_m3u8_url is not null and shikimori_id is not null
    union
    select links.anime_id from public.stream_season_links links
    join public.anime_episodes episode on episode.anime_id=links.stream_anime_id and episode.master_m3u8_url is not null
  ), candidates as (
    select a.shikimori_id,left(trim(a.data->>'title'),240) title
    from public.anime_catalog a left join views v on v.anime_id=a.shikimori_id
    where nullif(trim(a.data->>'title'),'') is not null
      and not (a.shikimori_id=any(coalesce(p_featured,'{}')))
      and not exists(select 1 from streamed where anime_id=a.shikimori_id)
    order by coalesce(v.viewers,0) desc,
      case when a.data->>'shikiRating' ~ '^[0-9]{1,2}(\.[0-9]{1,4})?$' then (a.data->>'shikiRating')::numeric else 0 end desc,
      a.shikimori_id
    limit 150
  ), seeded as (
    insert into public.stream_priority_queue(shikimori_id,anime_title,priority)
    select shikimori_id,title,'popular' from candidates
    on conflict(shikimori_id) do nothing returning 1
  ), featured as (
    insert into public.stream_priority_queue as q(shikimori_id,anime_title,priority)
    select a.shikimori_id,left(trim(a.data->>'title'),240),'featured'
    from public.anime_catalog a
    where cardinality(p_featured)<=20 and a.shikimori_id=any(p_featured) and nullif(trim(a.data->>'title'),'') is not null
    on conflict(shikimori_id) do update set priority=excluded.priority,anime_title=excluded.anime_title,
      status='pending',retry_at=null,updated_at=statement_timestamp()
    where q.status<>'processing'
    returning 1
  )
  select (select count(*) from seeded),(select count(*) from featured);
$$;
revoke all on function public.seed_popular_stream_requests(bigint[]) from public,anon,authenticated;
grant execute on function public.seed_popular_stream_requests(bigint[]) to service_role;

commit;
