begin;

-- A separate source name avoids attributing third-party streams to AniLibria.
alter table public.anime_episodes drop constraint anime_episodes_source_type_check;
alter table public.anime_episodes add constraint anime_episodes_source_type_check
  check (source_type in ('anilibria','self_hosted','external_hls'));

-- Atomic insert-only publisher: a simultaneous AniLiberty/self-hosted import always wins.
create function public.publish_external_anime_episode(
  p_anime_id bigint,p_episode int,p_master text,p_voices jsonb
) returns uuid language plpgsql security invoker set search_path='' as $$
declare result_id uuid;
begin
  if p_anime_id is null or p_anime_id < 1 or p_episode is null or p_episode not between 1 and 10000
    or p_master is null or length(p_master) > 2048
    or p_master !~ '^https://[a-zA-Z0-9.-]+/[^?#[:space:]]*\.m3u8$'
    or jsonb_typeof(p_voices) is distinct from 'array'
  then raise exception 'Invalid external episode'; end if;
  if jsonb_array_length(p_voices) not between 1 and 6 or not exists (
       select 1 from jsonb_to_recordset(p_voices) as v(studio_name text,lang text,is_default boolean)
       where v.lang in ('uk','ru'))
    or exists(select 1 from jsonb_to_recordset(p_voices) as v(studio_name text,lang text,is_default boolean)
       where nullif(trim(v.studio_name),'') is null or length(v.studio_name)>100 or v.lang is null or v.lang not in ('uk','ru','ja'))
    or (select count(*) from jsonb_to_recordset(p_voices) as v(studio_name text,lang text,is_default boolean)
       where v.is_default)<>1
  then raise exception 'Invalid external audio renditions'; end if;
  insert into public.anime_episodes(anime_id,shikimori_id,episode_number,master_m3u8_url,source_type)
  values(p_anime_id,p_anime_id,p_episode,p_master,'external_hls')
  on conflict(anime_id,episode_number) do nothing returning id into result_id;
  if result_id is null then return null; end if;
  insert into public.episode_voices(episode_id,studio_name,lang,is_default)
    select result_id,v.studio_name,v.lang,coalesce(v.is_default,false)
    from jsonb_to_recordset(p_voices) as v(studio_name text,lang text,is_default boolean);
  return result_id;
end;
$$;
revoke all on function public.publish_external_anime_episode(bigint,int,text,jsonb) from public,anon,authenticated;
grant execute on function public.publish_external_anime_episode(bigint,int,text,jsonb) to service_role;

create table public.external_stream_resolution_jobs(
  anime_id bigint primary key references public.anime_catalog(shikimori_id) on delete cascade,
  touched_at timestamptz not null default clock_timestamp(),
  next_attempt_at timestamptz not null default statement_timestamp()
);
create index external_stream_resolution_jobs_due on public.external_stream_resolution_jobs(next_attempt_at,anime_id);
alter table public.external_stream_resolution_jobs enable row level security;
revoke all on public.external_stream_resolution_jobs from public,anon,authenticated;
grant select,insert,update on public.external_stream_resolution_jobs to service_role;

-- Catalogue changes are already matched to the correct title and known episode keys.
create function public.enqueue_external_catalog_stream() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if old.data->>'episodeCount' is not distinct from new.data->>'episodeCount'
       and public.catalog_stream_episode_keys(old.data)=public.catalog_stream_episode_keys(new.data)
    then return new; end if;
  end if;
  if nullif(trim(new.data->>'title'),'') is null or
     not public.catalog_stream_missing(new.shikimori_id,public.catalog_stream_episode_keys(new.data))
  then return new; end if;
  insert into public.external_stream_resolution_jobs(anime_id) values(new.shikimori_id)
  on conflict(anime_id) do update set touched_at=clock_timestamp(),next_attempt_at=statement_timestamp();
  return new;
end;
$$;
revoke all on function public.enqueue_external_catalog_stream() from public,anon,authenticated;
create trigger enqueue_external_catalog_stream after insert or update of data on public.anime_catalog
for each row execute function public.enqueue_external_catalog_stream();

-- On demand uses the existing rate-limited browser request, not arbitrary client URLs.
create function public.enqueue_external_viewer_stream() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if old.last_requested_at is not distinct from new.last_requested_at then return new; end if;
  end if;
  insert into public.external_stream_resolution_jobs(anime_id)
  select a.shikimori_id from public.anime_catalog a
  where a.shikimori_id=new.shikimori_id and nullif(trim(a.data->>'title'),'') is not null
  and public.catalog_stream_missing(a.shikimori_id,public.catalog_stream_episode_keys(a.data))
  on conflict(anime_id) do nothing;
  return new;
end;
$$;
revoke all on function public.enqueue_external_viewer_stream() from public,anon,authenticated;
create trigger enqueue_external_viewer_stream after insert or update of last_requested_at on public.stream_priority_queue
for each row execute function public.enqueue_external_viewer_stream();

create function public.external_stream_resolution_due(p_limit int)
returns table(anime_id bigint,touched_at timestamptz,data jsonb)
language sql stable security invoker set search_path='' as $$
  select j.anime_id,j.touched_at,a.data
  from public.external_stream_resolution_jobs j join public.anime_catalog a on a.shikimori_id=j.anime_id
  where j.next_attempt_at<=statement_timestamp()
  order by j.next_attempt_at,j.anime_id limit greatest(1,least(coalesce(p_limit,6),12));
$$;
revoke all on function public.external_stream_resolution_due(int) from public,anon,authenticated;
grant execute on function public.external_stream_resolution_due(int) to service_role;

create function public.finish_external_stream_resolution(p_anime_id bigint,p_touched_at timestamptz)
returns void language sql security invoker set search_path='' as $$
  update public.external_stream_resolution_jobs set next_attempt_at=statement_timestamp()+interval '6 hours'
  where anime_id=p_anime_id and touched_at=p_touched_at;
$$;
revoke all on function public.finish_external_stream_resolution(bigint,timestamptz) from public,anon,authenticated;
grant execute on function public.finish_external_stream_resolution(bigint,timestamptz) to service_role;
commit;
