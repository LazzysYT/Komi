begin;

create function public.publish_self_hosted_episode(p_episode jsonb, p_voices jsonb, p_subtitles jsonb)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  published_id uuid;
begin
  if (p_episode->>'source_type') is distinct from 'self_hosted' then
    raise exception 'Expected a self-hosted episode';
  end if;

  published_id := public.publish_anime_episode(p_episode, p_voices);

  insert into public.episode_subtitles (episode_id, label, ass_url)
    select published_id, subtitle.label, subtitle.ass_url
    from jsonb_to_recordset(p_subtitles) as subtitle(label text, ass_url text)
    on conflict (episode_id, label) do update set ass_url = excluded.ass_url;

  return published_id;
end;
$$;

revoke execute on function public.publish_self_hosted_episode(jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.publish_self_hosted_episode(jsonb, jsonb, jsonb)
  to service_role;

commit;
