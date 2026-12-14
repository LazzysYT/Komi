-- Publish one verified, single-voice external stream. Never change an existing track.
create function public.append_direct_voice(p_anime_id bigint,p_episode int,p_url text,p_studio text,p_lang text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
  eid uuid;
  fresh boolean;
begin
  if p_anime_id is null or p_anime_id<1 or p_episode is null or p_episode not between 1 and 10000
     or p_lang is null or p_lang not in ('uk','ru') or nullif(trim(p_studio),'') is null or length(p_studio)>100
     or p_url is null or length(p_url)>2048 or p_url ~ '[[:space:]#]'
     or not (p_url ~ '^https://[a-zA-Z0-9.-]+/[^?]+\.m3u8$'
       or p_url ~ '^https://cache[0-9]*\.libria\.fun/videos/media/ts/[a-zA-Z0-9/_.-]+\.m3u8\?(countryIso|isAuthorized|isWithVideoAds|isWithVideoAdsAlways)=[a-zA-Z0-9]*(&(countryIso|isAuthorized|isWithVideoAds|isWithVideoAdsAlways)=[a-zA-Z0-9]*)*$'
       or p_url ~ '^https://video\.animetop\.info/[0-9]+/[0-9]+\.mp4$')
  then raise exception 'Invalid direct voice'; end if;
  insert into public.anime_episodes(anime_id,shikimori_id,episode_number,master_m3u8_url,source_type)
    values(p_anime_id,p_anime_id,p_episode,p_url,'external_hls')
    on conflict(anime_id,episode_number) do nothing returning id into eid;
  fresh:=found;
  if not fresh then
    select id into eid from public.anime_episodes
      where anime_id=p_anime_id and shikimori_id=p_anime_id and episode_number=p_episode
      and source_type<>'self_hosted' and master_m3u8_url is not null for update;
    if eid is null then return false; end if;
  end if;
  insert into public.episode_voices(episode_id,studio_name,lang,is_default,stream_url,source_type)
    values(eid,trim(p_studio),p_lang,fresh,p_url,'external_hls')
    on conflict(episode_id,studio_name,lang) do nothing;
  return found;
end;
$$;
revoke all on function public.append_direct_voice(bigint,int,text,text,text) from public,anon,authenticated;
grant execute on function public.append_direct_voice(bigint,int,text,text,text) to service_role;

-- Cancel conflicting legacy RU refreshes before they can change any tracks.
create function public.guard_direct_voice_refresh() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.source_type='anilibria' and (old.source_type='external_hls' or exists (
    select 1 from public.episode_voices v where v.episode_id=old.id
      and (v.stream_url is not null or v.lang <> 'ru' or v.studio_name <> 'AniLibria')
  )) then return null; end if;
  return new;
end;
$$;
revoke all on function public.guard_direct_voice_refresh() from public,anon,authenticated;
grant execute on function public.guard_direct_voice_refresh() to service_role;
create trigger guard_direct_voice_refresh before update of master_m3u8_url,source_type
on public.anime_episodes for each row execute function public.guard_direct_voice_refresh();
