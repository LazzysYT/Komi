begin;

create function public.normalize_stream_language(p_lang text, p_label text default '')
returns text language sql immutable set search_path='' as $$
  select case
    when lower(trim(p_lang)) in ('uk','ukr','ua') then 'uk'
    when lower(trim(p_lang)) in ('ru','rus') then 'ru'
    when lower(trim(p_lang)) in ('ja','jpn','jp') then 'ja'
    when lower(trim(p_lang)) ~ '^[a-z]{2,3}$' and lower(trim(p_lang)) not in ('und','mul') then lower(trim(p_lang))
    when p_label ~* 'україн|amanogawa|fanvoxua|aniua|glass moon|цікава ідея' then 'uk'
    when p_label ~* 'русск|anilibria|студийная банда|anidub|shiza|dream cast' then 'ru'
    when p_label ~* 'japanese|日本語|япон|\(jp\)' then 'ja'
    else 'und'
  end;
$$;

alter table public.episode_subtitles add column lang text not null default 'und';
update public.episode_subtitles set lang=public.normalize_stream_language(null,label);
-- Prefer an existing canonical row when old aliases describe the same track.
delete from public.episode_voices voice using public.episode_voices canonical
 where voice.episode_id=canonical.episode_id and voice.studio_name=canonical.studio_name
 and public.normalize_stream_language(voice.lang,voice.studio_name)=
     public.normalize_stream_language(canonical.lang,canonical.studio_name)
 and (voice.is_default,voice.id)<(canonical.is_default,canonical.id);
update public.episode_voices set lang=public.normalize_stream_language(lang,studio_name)
 where lang is distinct from public.normalize_stream_language(lang,studio_name);

create function public.normalize_stream_track()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_table_name='episode_voices' then
    new.lang=public.normalize_stream_language(new.lang,new.studio_name);
  else
    new.lang=public.normalize_stream_language(new.lang,new.label);
  end if;
  return new;
end;
$$;

create trigger normalize_stream_voice before insert or update on public.episode_voices
for each row execute function public.normalize_stream_track();
create trigger normalize_stream_subtitle before insert or update on public.episode_subtitles
for each row execute function public.normalize_stream_track();

create or replace function public.publish_anime_episode(p_episode jsonb, p_voices jsonb)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  published_id uuid;
begin
  insert into public.anime_episodes as episode (
    anime_id, shikimori_id, episode_number, master_m3u8_url, op_start, op_end, source_type
  )
  values (
    (p_episode->>'anime_id')::bigint, (p_episode->>'shikimori_id')::bigint,
    (p_episode->>'episode_number')::integer, p_episode->>'master_m3u8_url',
    (p_episode->>'op_start')::integer, (p_episode->>'op_end')::integer,
    p_episode->>'source_type'
  )
  on conflict (anime_id, episode_number) do update set
    shikimori_id = coalesce(excluded.shikimori_id, episode.shikimori_id),
    master_m3u8_url = excluded.master_m3u8_url,
    op_start = case when p_episode ? 'op_start' then excluded.op_start else episode.op_start end,
    op_end = case when p_episode ? 'op_end' then excluded.op_end else episode.op_end end,
    source_type = excluded.source_type
  where excluded.source_type = 'self_hosted' or episode.source_type <> 'self_hosted'
  returning episode.id into published_id;

  if published_id is null then
    return null;
  end if;

  update public.episode_voices set is_default = false
    where episode_id = published_id and is_default;

  insert into public.episode_voices (episode_id, studio_name, lang, is_default)
    select published_id, voice.studio_name, public.normalize_stream_language(voice.lang,voice.studio_name), bool_or(coalesce(voice.is_default, false))
    from jsonb_to_recordset(p_voices) as voice(studio_name text, lang text, is_default boolean)
    group by voice.studio_name,public.normalize_stream_language(voice.lang,voice.studio_name)
    on conflict (episode_id, studio_name, lang) do update
      set is_default = excluded.is_default;

  delete from public.episode_voices as existing
    where existing.episode_id = published_id and not exists (
      select 1 from jsonb_to_recordset(p_voices) as voice(studio_name text, lang text)
      where voice.studio_name = existing.studio_name and public.normalize_stream_language(voice.lang,voice.studio_name) = existing.lang
    );

  return published_id;
end;
$$;

create or replace function public.publish_self_hosted_episode(p_episode jsonb,p_voices jsonb,p_subtitles jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare episode uuid;
begin
  if (p_episode->>'source_type') is distinct from 'self_hosted' then
    raise exception 'Expected a self-hosted episode';
  end if;
  episode := public.publish_anime_episode(p_episode,p_voices);
  insert into public.episode_subtitles(episode_id,label,ass_url,lang)
  select episode,subtitle.label,subtitle.ass_url,coalesce(subtitle.lang,'und')
  from jsonb_to_recordset(p_subtitles) subtitle(label text,ass_url text,lang text)
  on conflict (episode_id,label) do update set ass_url=excluded.ass_url,lang=excluded.lang;
  return episode;
end;
$$;

alter table public.stream_priority_queue add column priority text not null default 'viewer'
  check (priority in ('viewer','new_release'));
create table public.stream_resolution_jobs (
  anime_id bigint primary key references public.anime_catalog(shikimori_id) on delete cascade,
  touched_at timestamptz not null default clock_timestamp(),
  next_attempt_at timestamptz not null default statement_timestamp()
);
create index stream_resolution_jobs_due on public.stream_resolution_jobs(next_attempt_at,anime_id);
alter table public.stream_resolution_jobs enable row level security;
revoke all on public.stream_resolution_jobs from public,anon,authenticated;
grant select,insert,update,delete on public.stream_resolution_jobs to service_role;

create function public.catalog_stream_episode_keys(p_data jsonb)
returns text[] language sql immutable set search_path='' as $$
  select coalesce(array_agg(distinct season||':'||episode order by season||':'||episode),'{}'::text[]) from (
    select case when item->>'season' ~ '^[1-9][0-9]{0,3}$' then item->>'season' else '1' end season,
      case when trim(item->>'number') ~ '^0*[1-9][0-9]{0,5}(\.0+)?$'
        then (split_part(trim(item->>'number'),'.',1)::int)::text
        else (substring(trim(item->>'title') from '(?i)^(?:Эпизод|Серия|Episode)\s+([1-9][0-9]{0,5})$')) end episode
    from jsonb_array_elements(case when jsonb_typeof(p_data->'episodes')='array' then p_data->'episodes' else '[]'::jsonb end) item
    where item->>'supplemental' is distinct from 'true'
  ) e where episode is not null;
$$;

create function public.catalog_stream_missing(p_id bigint,p_episodes text[])
returns boolean language sql stable set search_path='' as $$
  select case when cardinality(p_episodes)=0 then not exists (
    select 1 from public.anime_episodes e where e.master_m3u8_url is not null and (
      e.anime_id=p_id or e.shikimori_id=p_id or e.anime_id in (
        select stream_anime_id from public.stream_season_links where anime_id=p_id)))
    else exists (
      select 1 from unnest(p_episodes) episode
      left join public.stream_season_links l on l.anime_id=p_id and l.season_number=split_part(episode,':',1)::int
      where not exists (
        select 1 from public.anime_episodes e where e.master_m3u8_url is not null
        and e.episode_number=split_part(episode,':',2)::int and (
          e.anime_id=l.stream_anime_id or
          (l.season_number is null and split_part(episode,':',1)='1' and (e.anime_id=p_id or e.shikimori_id=p_id))))
    ) end;
$$;

create function public.enqueue_catalog_stream_resolution()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  keys text[];
  title text;
begin
  title := nullif(left(trim(new.data->>'title'),240),'');
  if title is null then return new; end if;
  keys := public.catalog_stream_episode_keys(new.data);
  if tg_op='UPDATE' and old.data->>'episodeCount' is not distinct from new.data->>'episodeCount'
    and keys=public.catalog_stream_episode_keys(old.data) then return new; end if;
  if not public.catalog_stream_missing(new.shikimori_id,keys) then return new; end if;

  insert into public.stream_resolution_jobs(anime_id) values(new.shikimori_id)
  on conflict(anime_id) do update set touched_at=clock_timestamp(),next_attempt_at=statement_timestamp();
  insert into public.stream_priority_queue as q(shikimori_id,anime_title,priority,retry_at)
  values(new.shikimori_id,title,'new_release',statement_timestamp()+interval '10 minutes')
  on conflict(shikimori_id) do update set
    priority=excluded.priority,anime_title=excluded.anime_title,
    status=case when q.status='processing' then q.status else 'pending' end,
    updated_at=case when q.status='processing' then q.updated_at else statement_timestamp() end,
    retry_at=case when q.status='processing' then q.retry_at else excluded.retry_at end;
  return new;
end;
$$;
create trigger enqueue_catalog_stream_resolution after insert or update of data on public.anime_catalog
for each row execute function public.enqueue_catalog_stream_resolution();

create function public.request_rendered_anime_streams(p_ids bigint[])
returns void language plpgsql security definer set search_path='' as $$
begin
  if p_ids is null or cardinality(p_ids)>20 then return; end if;
  insert into public.stream_priority_queue(shikimori_id,anime_title)
  select a.shikimori_id,left(trim(a.data->>'title'),240) from public.anime_catalog a
  where a.shikimori_id=any(p_ids) and nullif(trim(a.data->>'title'),'') is not null
  and not exists (select 1 from public.stream_priority_queue q where q.shikimori_id=a.shikimori_id)
  and public.catalog_stream_missing(a.shikimori_id,'{}'::text[])
  on conflict(shikimori_id) do nothing;
end;
$$;
revoke all on function public.request_rendered_anime_streams(bigint[]) from public;
grant execute on function public.request_rendered_anime_streams(bigint[]) to anon,authenticated;

create or replace function public.claim_stream_request()
returns setof public.stream_priority_queue language sql security invoker set search_path='' as $$
  update public.stream_priority_queue q set status='processing',updated_at=statement_timestamp(),retry_at=null
  where q.shikimori_id=(
    select candidate.shikimori_id from public.stream_priority_queue candidate
    where (candidate.status='pending' and (candidate.retry_at is null or candidate.retry_at<=statement_timestamp()))
      or (candidate.status='unavailable' and candidate.retry_at<=statement_timestamp())
      or (candidate.status='processing' and candidate.updated_at<statement_timestamp()-interval '2 hours')
    order by (candidate.priority='new_release') desc,candidate.requests_count desc,
      candidate.last_requested_at,candidate.shikimori_id
    limit 1 for update skip locked
  ) returning q.*;
$$;

create function public.stream_resolution_due()
returns table(anime_id bigint,touched_at timestamptz,names text[]) language sql security invoker set search_path='' as $$
  select j.anime_id,j.touched_at,array_remove(array[a.data->>'originalTitle',a.data->>'englishTitle',a.data->>'title'],null)
  from public.stream_resolution_jobs j join public.anime_catalog a on a.shikimori_id=j.anime_id
  where j.next_attempt_at<=statement_timestamp() order by j.next_attempt_at,j.anime_id limit 12;
$$;

create function public.finish_stream_resolution(p_anime_id bigint,p_touched_at timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
begin
  if exists(select 1 from public.anime_catalog a where a.shikimori_id=p_anime_id
    and public.catalog_stream_missing(p_anime_id,public.catalog_stream_episode_keys(a.data))) then
    update public.stream_resolution_jobs set next_attempt_at=statement_timestamp()+interval '1 hour'
      where anime_id=p_anime_id and touched_at=p_touched_at;
  else
    delete from public.stream_resolution_jobs where anime_id=p_anime_id and touched_at=p_touched_at;
  end if;
end;
$$;

create function public.stream_catalog_aliases(p_after bigint)
returns table(anime_id bigint,synonyms jsonb) language sql stable security invoker set search_path='' as $$
  select a.shikimori_id,jsonb_build_array(a.data->'synonyms',a.data->'alternativeTitles',
    a.data->'russian',a.data->'romaji',a.data->'english',a.data->'native',a.data#>'{anilist,synonyms}')
  from public.anime_catalog a where a.shikimori_id>p_after order by a.shikimori_id limit 500;
$$;

revoke all on function public.enqueue_catalog_stream_resolution(),public.normalize_stream_track(),
  public.catalog_stream_episode_keys(jsonb),public.catalog_stream_missing(bigint,text[]),
  public.stream_resolution_due(),public.finish_stream_resolution(bigint,timestamptz),
  public.stream_catalog_aliases(bigint) from public,anon,authenticated;
grant execute on function public.catalog_stream_episode_keys(jsonb),public.catalog_stream_missing(bigint,text[]),
  public.stream_resolution_due(),public.finish_stream_resolution(bigint,timestamptz),
  public.stream_catalog_aliases(bigint) to service_role;

commit;
