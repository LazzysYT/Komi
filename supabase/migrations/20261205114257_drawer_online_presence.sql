-- Return current state for the requested, discoverable profiles only.
-- A definer is required because heartbeat and privacy rows are private.
create or replace function public.komi_drawer_presence(p_candidates uuid[])
returns jsonb
language plpgsql security definer set search_path = ''
as $fn$
declare cutoff timestamptz := statement_timestamp() - interval '30 seconds';
begin
  if coalesce(cardinality(p_candidates),0) not between 1 and 1000 or not exists (
    select 1 from auth.users u
    where u.id = (select auth.uid()) and u.deleted_at is null
      and u.is_anonymous is not true
      and (u.email_confirmed_at is not null or u.phone_confirmed_at is not null)
  ) then
    return '{"online":[],"rooms":[]}'::jsonb;
  end if;

  return (
    with visible_profiles as materialized (
      select profile.user_id
      from public.komi_profiles profile
      where profile.user_id = any(p_candidates)
        and not exists (
          select 1 from komi_private.user_privacy x
          where x.user_id = profile.user_id and (x.invisible or x.hide_profile)
        )
    ),
    accessible_rooms as materialized (
      -- Reuse the same caller-specific filtering as the lobby, including private invitations.
      select id, anime_id, episode
      from jsonb_to_recordset(public.komi_party('list',null,'{}'::jsonb))
        as room(id uuid, anime_id text, episode integer)
    ),
    memberships as (
      select distinct on (p.user_id) p.user_id, room.id, room.anime_id, room.episode
      from public.komi_party_presence p
      join visible_profiles v using (user_id)
      join accessible_rooms room on room.id = p.room_id
      where p.last_seen > cutoff
      order by p.user_id, p.last_seen desc, room.id
    )
    select jsonb_build_object(
      'online', coalesce((
        select jsonb_agg(p.user_id) from komi_private.site_presence p
        join visible_profiles v using (user_id)
        where p.session_id = p.user_id and p.last_seen > cutoff
      ),'[]'::jsonb),
      'rooms', coalesce((select jsonb_agg(m) from memberships m),'[]'::jsonb)
    )
  );
end;
$fn$;

revoke all on function public.komi_drawer_presence(uuid[]) from public, anon, authenticated;
grant execute on function public.komi_drawer_presence(uuid[]) to authenticated;
