begin;

-- An AniLiberty import may not acquire a self-hosted episode reserved by a publisher.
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

commit;
