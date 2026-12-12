begin;

create table public.anime_episodes (
  id uuid primary key default gen_random_uuid(),
  anime_id bigint not null references public.anime_catalog (shikimori_id) on delete cascade,
  shikimori_id bigint check (shikimori_id > 0),
  episode_number integer not null check (episode_number > 0),
  master_m3u8_url text,
  op_start integer,
  op_end integer,
  source_type text not null check (source_type in ('anilibria', 'self_hosted')),
  updated_at timestamptz not null default now(),
  unique (anime_id, episode_number),
  check (
    (op_start is null and op_end is null) or
    (op_start is not null and op_end is not null and op_start >= 0 and op_end > op_start)
  )
);

create index anime_episodes_shikimori_id_idx
  on public.anime_episodes (shikimori_id, episode_number);

create table public.episode_voices (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references public.anime_episodes (id) on delete cascade,
  studio_name text not null check (btrim(studio_name) <> ''),
  lang text not null check (btrim(lang) <> ''),
  is_default boolean not null default false,
  unique (episode_id, studio_name, lang)
);

create unique index episode_voices_one_default_idx
  on public.episode_voices (episode_id) where is_default;

create table public.episode_subtitles (
  id uuid primary key default gen_random_uuid(),
  episode_id uuid not null references public.anime_episodes (id) on delete cascade,
  label text not null check (btrim(label) <> ''),
  ass_url text not null check (btrim(ass_url) <> ''),
  unique (episode_id, label)
);

alter table public.anime_episodes enable row level security;
alter table public.episode_voices enable row level security;
alter table public.episode_subtitles enable row level security;

revoke all on public.anime_episodes, public.episode_voices, public.episode_subtitles
  from public, anon, authenticated;
grant select on public.anime_episodes, public.episode_voices, public.episode_subtitles
  to anon, authenticated;
grant select, insert, update on public.anime_episodes, public.episode_voices, public.episode_subtitles
  to service_role;
grant delete on public.episode_voices to service_role;

create policy read_anime_episodes on public.anime_episodes for select
  to anon, authenticated using (true);
create policy read_episode_voices on public.episode_voices for select
  to anon, authenticated using (true);
create policy read_episode_subtitles on public.episode_subtitles for select
  to anon, authenticated using (true);

create function public.set_anime_episode_updated_at() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.set_anime_episode_updated_at()
  from public, anon, authenticated;

create trigger set_anime_episode_updated_at
before update on public.anime_episodes
for each row execute function public.set_anime_episode_updated_at();

-- The episode row also serializes changes to its voice catalog.
create function public.publish_anime_episode(p_episode jsonb, p_voices jsonb)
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
     or episode.master_m3u8_url is null
  returning episode.id into published_id;

  if published_id is null then
    return null;
  end if;

  update public.episode_voices set is_default = false
    where episode_id = published_id and is_default;

  insert into public.episode_voices (episode_id, studio_name, lang, is_default)
    select published_id, voice.studio_name, voice.lang, coalesce(voice.is_default, false)
    from jsonb_to_recordset(p_voices) as voice(studio_name text, lang text, is_default boolean)
    on conflict (episode_id, studio_name, lang) do update
      set is_default = excluded.is_default;

  delete from public.episode_voices as existing
    where existing.episode_id = published_id and not exists (
      select 1 from jsonb_to_recordset(p_voices) as voice(studio_name text, lang text)
      where voice.studio_name = existing.studio_name and voice.lang = existing.lang
    );

  return published_id;
end;
$$;

revoke execute on function public.publish_anime_episode(jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.publish_anime_episode(jsonb, jsonb) to service_role;

commit;
