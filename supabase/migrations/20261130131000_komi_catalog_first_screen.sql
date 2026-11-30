-- Same public projection and RLS as komi_catalog_cards. This view only
-- supplies numeric sort keys for the server-rendered first screen.
create or replace view public.komi_catalog_first_screen
with (security_invoker = true)
as
select shikimori_id, data,
  coalesce(
    substring(data->>'year' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
    substring(data->>'aired_on' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
    substring(data->>'airedOn' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
    substring(data->>'releaseYear' from '(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9]|$)'),
    '0'
  )::integer as catalog_year,
  case when btrim(data->>'shikiRating') ~ '^[+-]?([0-9]{1,16}(\.[0-9]{0,16})?|\.[0-9]{1,16})$'
    then btrim(data->>'shikiRating')::double precision else 0 end as catalog_rating
from public.komi_catalog_cards;

revoke all on public.komi_catalog_first_screen from public, anon, authenticated;
grant select on public.komi_catalog_first_screen to anon, authenticated;
