begin;

-- Unlike the lobby's caller-specific list, the homepage may only receive
-- recently active, explicitly public rooms and their public catalog IDs.
create or replace function public.get_homepage_public_watch_party()
returns table (id uuid, anime_id text, touched_at timestamptz)
language sql stable
security definer
set search_path = ''
as $$
    select room.id, room.anime_id, room.touched_at
    from public.komi_party_rooms as room
    where (select auth.uid()) is not null
      and room.private is false
      and room.touched_at > pg_catalog.statement_timestamp() - interval '2 minutes'
    order by room.touched_at desc, room.id
    limit 12
$$;

revoke all on function public.get_homepage_public_watch_party() from public, anon, authenticated;
grant execute on function public.get_homepage_public_watch_party() to authenticated;

commit;
