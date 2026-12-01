-- Limit the ranking before projecting JSON for the selected cards. Use the
-- public card view and its existing RLS for the response payload.
create or replace view public.komi_catalog_first_screen
with (security_invoker = true)
as
select cards.shikimori_id, cards.data, ranked.catalog_year, ranked.catalog_rating, ranked.catalog_watchable
from (
  select a.shikimori_id,
    coalesce(
      substring(a.data->>'year' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
      substring(a.data->>'aired_on' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
      substring(a.data->>'airedOn' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
      substring(a.data->>'releaseYear' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
      '0'
    )::integer as catalog_year,
    case when btrim(a.data->>'shikiRating') ~ '^[+-]?([0-9]{1,16}([.][0-9]{0,16})?|[.][0-9]{1,16})$'
      then a.data->>'shikiRating' else '0' end::double precision as catalog_rating,
    coalesce(
      a.sync_status = 'synced'
      and (a.komi_main_episode_count > 0 or a.komi_extra_episode_count > 0)
      and (a.shikimori_id <> 60566 or a.data->'komiCvhSourceChecked' = 'true'::jsonb),
      false
    ) as catalog_watchable
  from public.anime_catalog a
  order by catalog_watchable desc, catalog_year desc, catalog_rating desc, a.shikimori_id asc
  limit 48
) ranked
join public.komi_catalog_cards cards using (shikimori_id);

revoke all on public.komi_catalog_first_screen from public, anon, authenticated;
grant select on public.komi_catalog_first_screen to anon, authenticated;
-- Keep these expressions in the same order as the bounded selection below.
create index if not exists komi_anime_catalog_first_screen_idx on public.anime_catalog (
  (coalesce(
    sync_status = 'synced'
    and (komi_main_episode_count > 0 or komi_extra_episode_count > 0)
    and (shikimori_id <> 60566 or data->'komiCvhSourceChecked' = 'true'::jsonb),
    false
  )) desc,
  (coalesce(
    substring(data->>'year' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
    substring(data->>'aired_on' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
    substring(data->>'airedOn' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
    substring(data->>'releaseYear' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
    '0'
  )::integer) desc,
  ((case when btrim(data->>'shikiRating') ~ '^[+-]?([0-9]{1,16}([.][0-9]{0,16})?|[.][0-9]{1,16})$'
    then data->>'shikiRating' else '0' end)::double precision) desc,
  shikimori_id asc
);

