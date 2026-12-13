create table public.stream_season_links (
  anime_id bigint not null references public.anime_catalog(shikimori_id) on delete cascade,
  season_number integer not null check (season_number > 0),
  stream_anime_id bigint not null references public.anime_catalog(shikimori_id) on delete cascade,
  primary key (anime_id, season_number)
);
alter table public.stream_season_links enable row level security;
revoke all on public.stream_season_links from public, anon, authenticated;
grant select on public.stream_season_links to anon, authenticated;
grant select, insert, update, delete on public.stream_season_links to service_role;
create policy read_stream_season_links on public.stream_season_links for select to anon, authenticated using (true);

create table public.stream_priority_queue (
  shikimori_id bigint primary key references public.anime_catalog(shikimori_id) on delete cascade,
  anime_title text not null,
  requests_count integer not null default 1 check (requests_count > 0),
  status text not null default 'pending' check (status in ('pending','processing','completed','unavailable')),
  last_requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index stream_priority_pending on public.stream_priority_queue (requests_count desc,last_requested_at,shikimori_id)
  where status='pending';
create index stream_priority_recent on public.stream_priority_queue(last_requested_at);
alter table public.stream_priority_queue enable row level security;
revoke all on public.stream_priority_queue from public, anon, authenticated;
grant select, insert, update on public.stream_priority_queue to service_role;

create function public.request_anime_stream(p_shikimori_id bigint,p_title text)
returns void language plpgsql security definer set search_path='' as $$
declare
  canonical_title text;
  stamp timestamptz := pg_catalog.statement_timestamp();
begin
  if p_shikimori_id is null or p_shikimori_id < 1 or length(p_title)>240 then return; end if;
  select nullif(left(trim(a.data->>'title'),240),'') into canonical_title
  from public.anime_catalog a where a.shikimori_id=p_shikimori_id;
  if canonical_title is null then return; end if;
  perform pg_catalog.pg_advisory_xact_lock(92138524);
  if (select count(*) from public.stream_priority_queue where last_requested_at > stamp - interval '1 minute') >= 60 then return; end if;
  insert into public.stream_priority_queue as q(shikimori_id,anime_title,last_requested_at,updated_at)
    values (p_shikimori_id,canonical_title,stamp,stamp)
  on conflict (shikimori_id) do update set
    requests_count=least(q.requests_count::bigint+1,2147483647)::int,
    last_requested_at=stamp,
    status=case when q.status in ('unavailable','completed') and q.updated_at < stamp-interval '1 day'
      then 'pending' else q.status end,
    updated_at=case when q.status in ('unavailable','completed') and q.updated_at < stamp-interval '1 day'
      then stamp else q.updated_at end
  where q.last_requested_at < stamp-interval '5 minutes';
end $$;
revoke all on function public.request_anime_stream(bigint,text) from public;
grant execute on function public.request_anime_stream(bigint,text) to anon,authenticated;

create function public.claim_stream_request()
returns setof public.stream_priority_queue language sql security invoker set search_path='' as $$
  update public.stream_priority_queue q set status='processing',updated_at=statement_timestamp()
  where q.shikimori_id=(
    select candidate.shikimori_id from public.stream_priority_queue candidate
    where candidate.status='pending' or
      (candidate.status='processing' and candidate.updated_at < statement_timestamp()-interval '2 hours')
    order by candidate.requests_count desc,candidate.last_requested_at,candidate.shikimori_id
    limit 1 for update skip locked
  ) returning q.*;
$$;
revoke all on function public.claim_stream_request() from public,anon,authenticated;
grant execute on function public.claim_stream_request() to service_role;

create function public.stream_catalog_metadata(p_after bigint)
returns table(anime_id bigint, title text, original_title text, english_title text, release_year text, release_type text, seasons jsonb, explicit_links jsonb)
language sql stable security invoker set search_path='' as $$
  select catalog.shikimori_id,catalog.data->>'title',catalog.data->>'originalTitle',catalog.data->>'englishTitle',
    catalog.data->>'year',catalog.data->>'type',
    (select jsonb_object_agg(s.season,s.n) from (
      select case when item->>'season' ~ '^[1-9][0-9]{0,3}$' then item->>'season' else '1' end as season,count(*) as n
      from jsonb_array_elements(case when jsonb_typeof(catalog.data->'episodes')='array' then catalog.data->'episodes' else '[]'::jsonb end) item
      where coalesce(item->>'supplemental','false') <> 'true' group by 1
    ) s),catalog.data->'seasonShikimoriIds'
  from (select a.shikimori_id,a.data from public.anime_catalog a where a.shikimori_id>p_after order by a.shikimori_id limit 500) catalog
  order by catalog.shikimori_id;
$$;
revoke all on function public.stream_catalog_metadata(bigint) from public,anon,authenticated;
grant execute on function public.stream_catalog_metadata(bigint) to service_role;

create function public.stream_available_anime_ids()
returns bigint[] language sql stable security invoker set search_path='' as $$
  select coalesce(array_agg(distinct anime_id),'{}'::bigint[]) from public.anime_episodes where master_m3u8_url is not null;
$$;
revoke all on function public.stream_available_anime_ids() from public,anon,authenticated;
grant execute on function public.stream_available_anime_ids() to service_role;

create function public.stream_title_voices(p_anime_id bigint)
returns table(studio_name text) language sql stable security invoker set search_path='' as $$
  select distinct voice.studio_name
  from public.episode_voices voice join public.anime_episodes episode on episode.id=voice.episode_id
  where episode.master_m3u8_url is not null and episode.anime_id in (
    select p_anime_id union all select stream_anime_id from public.stream_season_links where anime_id=p_anime_id
  )
  order by voice.studio_name limit 32;
$$;
revoke all on function public.stream_title_voices(bigint) from public;
grant execute on function public.stream_title_voices(bigint) to anon,authenticated,service_role;

create table public.media_upload_leases (
  bucket text primary key,
  lease_id uuid not null,
  expires_at timestamptz not null
);
alter table public.media_upload_leases enable row level security;
revoke all on public.media_upload_leases from public,anon,authenticated;
grant select, insert, update, delete on public.media_upload_leases to service_role;

create function public.acquire_media_upload_slot(p_bucket text,p_lease_id uuid)
returns boolean language sql security invoker set search_path='' as $$
  with acquired as (
    insert into public.media_upload_leases as lease values(p_bucket,p_lease_id,statement_timestamp()+interval '2 hours')
    on conflict(bucket) do update set lease_id=excluded.lease_id,expires_at=excluded.expires_at
    where lease.expires_at<statement_timestamp()
    returning 1
  ) select exists(select 1 from acquired);
$$;
revoke all on function public.acquire_media_upload_slot(text,uuid) from public,anon,authenticated;
grant execute on function public.acquire_media_upload_slot(text,uuid) to service_role;

create function public.release_media_upload_slot(p_bucket text,p_lease_id uuid)
returns void language sql security invoker set search_path='' as $$
  delete from public.media_upload_leases where bucket=p_bucket and lease_id=p_lease_id;
$$;
revoke all on function public.release_media_upload_slot(text,uuid) from public,anon,authenticated;
grant execute on function public.release_media_upload_slot(text,uuid) to service_role;
