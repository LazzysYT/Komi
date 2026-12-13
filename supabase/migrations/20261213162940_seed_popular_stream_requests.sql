begin;

alter table public.stream_priority_queue drop constraint stream_priority_queue_priority_check;
alter table public.stream_priority_queue add constraint stream_priority_queue_priority_check
  check (priority in ('viewer','popular','new_release','featured'));

create function public.seed_popular_stream_requests(p_featured bigint[] default '{}')
returns table(popular_count bigint,featured_count bigint)
language sql security invoker set search_path='' as $$
  with views as (
    select anime_id,count(*) as viewers
    from public.komi_watch_progress
    where updated_at>=statement_timestamp()-interval '90 days' and position_seconds>0
    group by anime_id
  ), candidates as (
    select a.shikimori_id,left(trim(a.data->>'title'),240) title
    from public.anime_catalog a left join views v on v.anime_id=a.shikimori_id
    where nullif(trim(a.data->>'title'),'') is not null
      and not (a.shikimori_id=any(coalesce(p_featured,'{}')))
      and public.catalog_stream_missing(a.shikimori_id,'{}')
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

create or replace function public.claim_stream_request()
returns setof public.stream_priority_queue language sql security invoker set search_path='' as $$
  update public.stream_priority_queue q set status='processing',updated_at=statement_timestamp(),retry_at=null
  where q.shikimori_id=(
    select candidate.shikimori_id from public.stream_priority_queue candidate
    where (candidate.status='pending' and (candidate.retry_at is null or candidate.retry_at<=statement_timestamp()))
      or (candidate.status='unavailable' and candidate.retry_at<=statement_timestamp())
      or (candidate.status='processing' and candidate.updated_at<statement_timestamp()-interval '2 hours')
    order by case candidate.priority when 'featured' then 0 when 'new_release' then 1
      when 'popular' then 2 else 3 end,candidate.requests_count desc,candidate.last_requested_at,candidate.shikimori_id
    limit 1 for update skip locked
  ) returning q.*;
$$;

commit;
