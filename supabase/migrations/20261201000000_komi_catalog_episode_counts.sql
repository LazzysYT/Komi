-- Keep the legacy raw episodeCount for callers that need stored slots, but
-- publish the same main/extra distinction as the player. Compute only at write
-- time so the public card projection need not inspect or expose source data.
alter table public.anime_catalog
    add column komi_main_episode_count integer not null default 0,
    add column komi_extra_episode_count integer not null default 0;
grant select (komi_main_episode_count, komi_extra_episode_count)
    on public.anime_catalog to anon, authenticated;

create function public.komi_refresh_catalog_episode_counts()
returns trigger
language plpgsql security invoker set search_path = ''
as $function$
begin
    if tg_op = 'UPDATE'
       and old.shikimori_id is not distinct from new.shikimori_id
       and old.data->'episodes' is not distinct from new.data->'episodes'
       and old.komi_main_episode_count is not distinct from new.komi_main_episode_count
       and old.komi_extra_episode_count is not distinct from new.komi_extra_episode_count then
        return new;
    end if;

    if jsonb_typeof(new.data->'episodes') is distinct from 'array' then
        new.komi_main_episode_count := 0;
        new.komi_extra_episode_count := 0;
        return new;
    end if;

    with source_rows as (
        select episode, ordinal, btrim(episode->>'number') as number_text,
            case when btrim(episode->>'season') ~ '^[+-]?[0-9]{1,6}(\.[0-9]{1,6})?$'
                then coalesce(nullif(btrim(episode->>'season')::numeric, 0), 1) else 1 end as season
        from pg_catalog.jsonb_array_elements(new.data->'episodes') with ordinality x(episode, ordinal)
        where jsonb_typeof(episode) = 'object'
    ), numbered as (
        select *,
            case when number_text ~ '^[0-9]+$'
                then 'n:' || coalesce(nullif(ltrim(number_text, '0'), ''), '0')
                else 'r:' || ordinal::text end as slot,
            coalesce(case when number_text ~ '^[0-9]{1,6}(\.0+)?$'
                then nullif(split_part(number_text, '.', 1)::integer, 0) end,
                substring(btrim(episode->>'title') from '(?i)^(?:Эпизод|Серия|Episode)[[:space:]]+([0-9]{1,6})$')::integer
            ) as episode_number
        from source_rows
    ), merged as (
        -- Source variants sharing a numbered season slot are a single episode.
        -- A mixed duplicate counts as main unless every variant says extra.
        select season, slot, min(ordinal) as ordinal, max(episode_number) as episode_number,
            bool_and(coalesce(episode->'supplemental' = 'true'::jsonb, false)) as explicit_extra,
            bool_and(case when new.shikimori_id = 5114 and season = 1 and jsonb_typeof(episode->'sources') = 'object'
                then coalesce(episode->'sources' ? 'Озвучка STEPonee'
                    and (episode->'sources') - 'Озвучка STEPonee' = '{}'::jsonb
                    and jsonb_typeof(episode->'sources'->'Озвучка STEPonee') = 'string'
                    and btrim(episode->'sources'->>'Озвучка STEPonee') ~* '^https://[^[:space:]@/]+([/?#][^[:space:]]*)?$', false)
                else false end) as known_legacy_source,
            count(distinct case when new.shikimori_id = 5114 and season = 1 then episode->'sources'->>'Озвучка STEPonee' end) = 1 as single_legacy_source
        from numbered
        group by season, slot
    ), classification as (
        -- Preserve the existing player exception for known legacy import data;
        -- a threshold alone must not reclassify unrelated titles/continuations.
        select *, new.shikimori_id = 5114 and season = 1
            and not explicit_extra and episode_number between 65 and 68
            and known_legacy_source and single_legacy_source as legacy_candidate
        from merged
    ), counted as (
        select *, count(*) filter (where not explicit_extra and not coalesce(legacy_candidate, false))
            over (partition by season) as ordinary_slots
        from classification
    )
    select count(*) filter (where not extra), count(*) filter (where extra)
        into new.komi_main_episode_count, new.komi_extra_episode_count
    from (select explicit_extra or (coalesce(legacy_candidate, false) and ordinary_slots = 64) as extra from counted) x;
    return new;
end;
$function$;
revoke all on function public.komi_refresh_catalog_episode_counts() from public, anon, authenticated;
create trigger komi_refresh_catalog_episode_counts
before insert or update of shikimori_id, data, komi_main_episode_count, komi_extra_episode_count
on public.anime_catalog for each row
execute function public.komi_refresh_catalog_episode_counts();

-- Explicit column target recomputes the inventory without changing raw data or
-- updated_at (and without firing data-update triggers for watch notifications).
update public.anime_catalog
    set komi_main_episode_count = -1
    where case when jsonb_typeof(data->'episodes') = 'array' then jsonb_array_length(data->'episodes') > 0 else false end;

create or replace view public.komi_catalog_cards
with (security_invoker = true)
as
select shikimori_id,
    (data - 'episodes' - 'screenshots' - 'desc' - 'trailer' - 'ratings') || jsonb_build_object(
        'episodeCount', case when jsonb_typeof(data->'episodes') = 'array'
            then jsonb_array_length(data->'episodes') else 0 end,
        'mainEpisodeCount', komi_main_episode_count,
        'extraEpisodeCount', komi_extra_episode_count,
        'syncStatus', sync_status
    ) as data,
    updated_at
from public.anime_catalog;
