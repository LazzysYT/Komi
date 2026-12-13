alter table public.anime_episodes add column last_opened_at timestamptz;
create index anime_episodes_self_hosted_opened on public.anime_episodes
  ((coalesce(last_opened_at,updated_at)),id) where source_type='self_hosted';

alter table public.stream_priority_queue add column retry_at timestamptz;
update public.stream_priority_queue set retry_at=updated_at+interval '7 days' where status='unavailable';
create index stream_priority_retry on public.stream_priority_queue(retry_at)
  where status='unavailable';

create or replace function public.claim_stream_request()
returns setof public.stream_priority_queue language sql security invoker set search_path='' as $$
  update public.stream_priority_queue q set status='processing',updated_at=statement_timestamp(),retry_at=null
  where q.shikimori_id=(
    select candidate.shikimori_id from public.stream_priority_queue candidate
    where (candidate.status='pending' and (candidate.retry_at is null or candidate.retry_at<=statement_timestamp()))
      or (candidate.status='unavailable' and candidate.retry_at<=statement_timestamp())
      or (candidate.status='processing' and candidate.updated_at<statement_timestamp()-interval '2 hours')
    order by candidate.requests_count desc,candidate.last_requested_at,candidate.shikimori_id
    limit 1 for update skip locked
  ) returning q.*;
$$;

create or replace function public.request_anime_stream(p_shikimori_id bigint,p_title text)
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
    status=case when q.status='completed' and q.updated_at < stamp-interval '1 day'
      then 'pending' else q.status end,
    updated_at=case when q.status='completed' and q.updated_at < stamp-interval '1 day'
      then stamp else q.updated_at end
  where q.last_requested_at < stamp-interval '5 minutes';
end $$;

create function public.mark_self_hosted_stream_open(p_episode_id uuid)
returns void language sql security definer set search_path='' as $$
  update public.anime_episodes set last_opened_at=statement_timestamp()
  where id=p_episode_id and source_type='self_hosted'
    and (last_opened_at is null or last_opened_at < statement_timestamp()-interval '5 minutes');
$$;
revoke all on function public.mark_self_hosted_stream_open(uuid) from public;
grant execute on function public.mark_self_hosted_stream_open(uuid) to anon,authenticated;

create table public.retired_dub_streams (
  bucket text not null check (bucket='komi-self-hosted'),
  prefix text not null check (prefix ~ '^self-hosted/[1-9][0-9]*/[1-9][0-9]*/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/$'),
  retired_at timestamptz not null default now(),
  primary key(bucket,prefix)
);
alter table public.retired_dub_streams enable row level security;
revoke all on public.retired_dub_streams from public,anon,authenticated;
grant select,insert,delete on public.retired_dub_streams to service_role;
grant delete on public.anime_episodes to service_role;

create function public.dub_rotation_candidates(p_after text,p_after_id uuid)
returns table(id uuid,master_m3u8_url text,opened_at timestamptz)
language sql stable security invoker set search_path='' as $$
  select e.id,e.master_m3u8_url,coalesce(e.last_opened_at,e.updated_at) as opened_at
  from public.anime_episodes e
  where e.source_type='self_hosted' and e.master_m3u8_url is not null
    and coalesce(e.last_opened_at,e.updated_at) < statement_timestamp()-interval '6 hours'
    and (p_after is null or (coalesce(e.last_opened_at,e.updated_at),e.id) > (p_after::timestamptz,p_after_id))
  order by opened_at,e.id limit 200;
$$;
revoke all on function public.dub_rotation_candidates(text,uuid) from public,anon,authenticated;
grant execute on function public.dub_rotation_candidates(text,uuid) to service_role;

create function public.retire_dub_stream(p_episode_id uuid,p_master text,p_bucket text,p_prefix text,p_lease_id uuid,p_opened_at timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if p_bucket is distinct from 'komi-self-hosted'
    or not exists(select 1 from public.media_upload_leases
      where bucket=p_bucket and lease_id=p_lease_id and expires_at>statement_timestamp())
    or right(p_master,length(p_prefix)+11) is distinct from p_prefix || 'master.m3u8'
  then return false; end if;
  delete from public.anime_episodes e
  where e.id=p_episode_id and e.source_type='self_hosted' and e.master_m3u8_url=p_master
    and p_prefix like 'self-hosted/' || e.anime_id || '/' || e.episode_number || '/%'
    and coalesce(e.last_opened_at,e.updated_at)=p_opened_at
    and p_opened_at < statement_timestamp()-interval '6 hours';
  if not found then return false; end if;
  insert into public.retired_dub_streams(bucket,prefix) values(p_bucket,p_prefix) on conflict do nothing;
  return true;
end $$;
revoke all on function public.retire_dub_stream(uuid,text,text,text,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.retire_dub_stream(uuid,text,text,text,uuid,timestamptz) to service_role;
