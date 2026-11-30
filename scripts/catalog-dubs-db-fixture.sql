\set ON_ERROR_STOP on
-- Disposable database: only the agreed episode-count columns are scaffolded.
create role anon nologin;
create role authenticated nologin;
create schema komi_private;
create table public.anime_catalog(shikimori_id bigint primary key,data jsonb not null,
 sync_status text,updated_at timestamptz not null default now(),komi_main_episode_count int,komi_extra_episode_count int);
grant select (shikimori_id,data,sync_status,updated_at,komi_main_episode_count,komi_extra_episode_count) on public.anime_catalog to anon,authenticated;
\ir ../supabase/migrations/202611090005_catalog_cards.sql
insert into public.anime_catalog(shikimori_id,sync_status,data,komi_main_episode_count,komi_extra_episode_count) values
 (1,'synced','{"komiVerifiedDubMask":3,"episodes":[{"number":1,"sources":{"Default":"https://media.example/episode.mp4","Субтитры русский":"https://kodikplayer.com/serial/1"}}]}',1,0);
\ir ../supabase/migrations/20261201000100_komi_catalog_verified_dubs.sql
do $$ begin
 if (select data->>'komiVerifiedDubMask' from public.komi_catalog_cards where shikimori_id=1) is not null then raise exception 'User JSON overwrote server flag';end if;
end $$;
update public.anime_catalog set komi_verified_dub_mask=3 where shikimori_id=1;
insert into public.anime_catalog(shikimori_id,sync_status,data,komi_main_episode_count,komi_extra_episode_count) values
 (2,'synced','{"episodes":[{"number":1,"sources":{"RUS · Студия":"https://media.example/episode.m3u8?token=abc","UKR SUB · Team":"https://moonanime.art/embed/1"}}]}',1,0),
 (3,'synced','{"episodes":[{"title":"Серия 1","sources":{"UKR · Team":"<iframe src=\"//moonanime.art/embed/2?a=1&amp;b=2\"></iframe>","RUS · Субтитры":"https://kodikplayer.com/serial/2"}}]}',1,0),
 (4,'synced','{"episodes":[{"number":"01.0","sources":{"Без рекламы · RUS · Студия":"https://media.example/episode.mp4","UKR · Team":"https://ashdi.vip/embed/2"}}]}',1,0),
 (5,'synced','{"episodes":[{"number":1,"supplemental":true,"sources":{"RUS · Студия":"https://kodikplayer.com/serial/1","UKR · Team":"https://fenixplay.xyz/embed/2"}},{"number":2,"sources":{"RUS · Студия":"https://anivibe.pro/embed/2","UKR · Team":"https://not-proven.example/embed/2"}}]}',1,1),
 (6,'announced','{"episodes":[{"number":1,"sources":{"RUS · Студия":"https://media.example/sample.mp4","UKR · Team":"https://moonanime.art/embed/2"}}]}',null,null),
 (7,'synced','{"audio":"UKR","language":"RUS","episodes":[{"sources":{"RUS · Студия":"https://media.example/episode.mp4"}},{"number":2,"sources":{"Озвучка AniLibria":"https://kodikplayer.com/serial/1","UKR · Team":"https://moonanime.art@evil.example/embed/2","RUS · Студия":"javascript:alert(1)","UKR · Студия":"https://storage.googleapis.com/gtv-videos-bucket/sample/clip.mp4","UKR · Other":"https://moonanime.art/?article=2"}}]}',1,0),
 (8,'synced','{"episodes":[{"number":1,"sources":{"Дубляж український Team":"https://tortuga.tw/embed/1","Дубляж русский Team":"https://ru.yummyani.me/player/2"}}]}',1,0),
 (5114,'synced','{"episodes":[{"season":1,"number":2,"sources":{"RUS · Team":"https://kodikplayer.com/serial/7884/d5bb968fd3ac83b29b02a5c955166563/720p?episode=2&only_episode=true&season=1"}}]}',1,0);
set role anon;
do $$ begin
 if (select array_agg((data->>'komiVerifiedDubMask')::int order by shikimori_id) from public.komi_catalog_cards)
 is distinct from array[0,1,2,3,0,0,0,3,0] then
   raise exception 'Mask mismatch: %',(select array_agg(data->>'komiVerifiedDubMask' order by shikimori_id) from public.komi_catalog_cards);
 end if;
 if exists(select 1 from public.komi_catalog_cards where data ? 'episodes') then raise exception 'Playback links exposed to public catalog';end if;
 if (select data->>'extraEpisodeCount' from public.komi_catalog_cards where shikimori_id=5)<>'1' then raise exception 'Lost episode count composition';end if;
end $$;
reset role;
update public.anime_catalog set sync_status='failed' where shikimori_id=4;
update public.anime_catalog set shikimori_id=12 where shikimori_id=5114;
update public.anime_catalog set data='{"episodes":[{"number":1,"sources":{"UKR · Team":"https://moonanime.art/embed/1"}}]}' where shikimori_id=2;
do $$ begin
 if (select komi_verified_dub_mask from public.anime_catalog where shikimori_id=12)<>1 then raise exception 'Source rule not recomputed when title id changed';end if;
 if (select komi_verified_dub_mask from public.anime_catalog where shikimori_id=4)<>0 then raise exception 'Stale sync status accepted';end if;
 if (select komi_verified_dub_mask from public.anime_catalog where shikimori_id=2)<>2 then raise exception 'Source changes not recomputed';end if;
end $$;
select 'PASS: strict voice-based mask, supported embeds, source guard, no URLs, trigger updates, view composition' as result;
