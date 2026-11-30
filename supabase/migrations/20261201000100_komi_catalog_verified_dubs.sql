begin;
set local lock_timeout = '3s';
set local statement_timeout = '15s';

-- Null means not indexed, 0 means no confirmed track, 1=RU, 2=UA, 3=both.
-- No non-null default, generated-column rewrite, or whole-catalog DML at deploy.
alter table public.anime_catalog add column komi_verified_dub_mask smallint;
grant select (komi_verified_dub_mask) on public.anime_catalog to anon,authenticated;

create function komi_private.verified_catalog_dub_mask(p_id bigint,p_sync text,p_data jsonb)
returns smallint language plpgsql immutable security invoker set search_path='' as $$
declare
  mask smallint:=0; bit smallint; item jsonb; track record;
  number_text text; season_text text; label text; uri text; hostname text; pathname text; search_text text;
begin
  if p_sync is distinct from 'synced' or pg_catalog.jsonb_typeof(p_data->'episodes') is distinct from 'array' then return mask; end if;
  for item in select value from pg_catalog.jsonb_array_elements(p_data->'episodes') loop
    if pg_catalog.jsonb_typeof(item) is distinct from 'object'
      or item->'supplemental'='true'::jsonb or item->'isSupplemental'='true'::jsonb or item->'isExtra'='true'::jsonb
      or pg_catalog.lower(coalesce(item->>'kind',item->>'type','')) in ('extra','special','bonus','supplemental')
      or pg_catalog.jsonb_typeof(item->'sources') is distinct from 'object' then continue; end if;
    number_text:=pg_catalog.btrim(coalesce(item->>'number',''));
    if number_text !~ '^[0-9]{1,6}(\.0+)?$' or number_text ~ '^0+(\.0+)?$' then
      number_text:=pg_catalog.substring(pg_catalog.btrim(coalesce(item->>'title','')),
        '^(?:Эпизод|Серия|Episode)[[:space:]]+([1-9][0-9]{0,5})$');
    end if;
    if number_text is null then continue; end if;
    season_text:=pg_catalog.btrim(coalesce(item->>'season','1'));
    for track in select key,value from pg_catalog.jsonb_each(item->'sources') loop
      if pg_catalog.jsonb_typeof(track.value) is distinct from 'string' then continue; end if;
      label:=pg_catalog.regexp_replace(pg_catalog.btrim(track.key),'^Без рекламы[[:space:]]*·[[:space:]]*','','i');
      -- Never infer a language from provider names, studios, localization, metadata or ads.
      if label ~* '(?:\m(?:subs?|subtitles)\M|субтитр)' then continue; end if;
      if label ~* '^(RUS[[:space:]]*·|(Озвучка|Дубляж)[[:space:]]+русск(ая|ий)([[:space:]]|$))' then bit:=1;
      elsif label ~* '^(UKR[[:space:]]*·|(Озвучка|Дубляж)[[:space:]]+(украинск(ая|ий)|українськ(а|ий))([[:space:]]|$))' then bit:=2;
      else continue;
      end if;
      if (mask & bit)<>0 then continue; end if;
      uri:=pg_catalog.btrim(track.value#>>'{}');
      if pg_catalog.length(uri)>2048 then continue; end if;
      if uri ~* '^<iframe\M' then
        uri:=pg_catalog.substring(uri,'(?i)[[:space:]]src[[:space:]]*=[[:space:]]*["'']([^"''<>]+)["'']');
        uri:=pg_catalog.replace(pg_catalog.replace(uri,'&amp;','&'),'&AMP;','&');
      end if;
      if pg_catalog.left(uri,2)='//' then uri:='https:'||uri;end if;
      -- Equivalent conservative HTTPS validation for public URLs; no credentials, custom ports,
      -- unsafe whitespace, control characters, local addresses, or ambiguous/embed-less URLs.
      if uri is null or uri !~* '^https://[a-z0-9.-]+(?::443)?/[^[:space:][:cntrl:]<>"\\#]+$' then continue; end if;
      hostname:=pg_catalog.lower(pg_catalog.substring(uri,'(?i)^https://([a-z0-9.-]+)'));
      pathname:=pg_catalog.split_part(pg_catalog.regexp_replace(uri,'(?i)^https://[^/]+',''), '?',1);
      if hostname !~ '^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$'
       or hostname ~ '\.(local|localhost|internal|invalid)$'
       or hostname ~ '(^|\.)anivibe\.pro$'
       or (hostname in ('commondatastorage.googleapis.com','storage.googleapis.com') and pathname like '/gtv-videos-bucket/sample/%')
       or pathname in ('','/') then continue;end if;
      -- The specific known bad title 5114 Kodik player is suppressed by watchEpisodeSources.
      if p_id=5114 and season_text in ('1','1.0') and number_text ~ '^0*2(?:\.0+)?$'
          and hostname='kodikplayer.com' and pathname='/serial/7884/d5bb968fd3ac83b29b02a5c955166563/720p' then
         search_text:=pg_catalog.split_part(uri,'?',2);
         if search_text ~ '(^|&)season=1(&|$)' and search_text ~ '(^|&)only_episode=true(&|$)'
            and search_text ~ '(^|&)episode=2(&|$)' then continue;end if;
      end if;
      -- Verified direct formats, or persisted episodes attached to established Komi player hosts.
      -- Mikai metadata-only/on-demand embeds never enter this table by this migration.
      if pathname !~* '\.(mp4|m3u8|webm|ogg)$'
         and hostname !~ '^(www\.)?kodik(player|db|cdn)?\.(com|info|cc|biz|net)$'
         and hostname not in ('ru.yummyani.me','alloha.yani.tv','moonanime.art','fenixplay.xyz','ashdi.vip','tortuga.tw') then continue; end if;
      mask:=(mask|bit)::smallint;
      if mask=3 then return mask; end if;
    end loop;
  end loop;
  return mask;
end;
$$;
revoke all on function komi_private.verified_catalog_dub_mask(bigint,text,jsonb) from public,anon,authenticated;

create function komi_private.refresh_catalog_dub_mask()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if old.komi_verified_dub_mask is not null and old.komi_verified_dub_mask is not distinct from new.komi_verified_dub_mask
       and old.shikimori_id is not distinct from new.shikimori_id
       and old.sync_status is not distinct from new.sync_status
       and old.data->'episodes' is not distinct from new.data->'episodes' then
      return new;
    end if;
  end if;
  new.komi_verified_dub_mask:=komi_private.verified_catalog_dub_mask(new.shikimori_id,new.sync_status::text,new.data);
  return new;
end;
$$;
revoke all on function komi_private.refresh_catalog_dub_mask() from public,anon,authenticated;
create trigger trg_komi_catalog_verified_dub_mask
before insert or update of data,sync_status,shikimori_id,komi_verified_dub_mask on public.anime_catalog
for each row execute function komi_private.refresh_catalog_dub_mask();

-- Preserve the existing view columns and the previous main/extra count migration.
-- The final right-hand value overwrites an input JSON key with the same spelling.
create or replace view public.komi_catalog_cards
with (security_invoker=true) as
select shikimori_id,
  (data - 'episodes' - 'screenshots' - 'desc' - 'trailer' - 'ratings') ||
   pg_catalog.jsonb_build_object(
     'episodeCount',case when pg_catalog.jsonb_typeof(data->'episodes')='array' then pg_catalog.jsonb_array_length(data->'episodes') else 0 end,
     'syncStatus',sync_status,
     'mainEpisodeCount',komi_main_episode_count,
     'extraEpisodeCount',komi_extra_episode_count,
     'komiVerifiedDubMask',komi_verified_dub_mask
   ) as data,
  updated_at
from public.anime_catalog;
commit;
