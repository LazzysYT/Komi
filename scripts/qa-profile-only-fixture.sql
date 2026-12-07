-- Only applied to the runner's disposable Supabase. Production owner policies
-- for lists, progress, profiles and notifications come from the actual foundation.
create table public.komi_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  anime_id bigint not null,
  category text not null,
  primary key (user_id, anime_id)
);
alter table public.komi_favorites enable row level security;
create policy "fixture favorites own" on public.komi_favorites for all
  to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.komi_favorites to authenticated;
revoke all on public.komi_favorites from anon;

create table public.anime_catalog (
  shikimori_id bigint primary key,
  data jsonb not null,
  sync_status text not null default 'synced',
  komi_main_episode_count integer generated always as (
    case when jsonb_typeof(data->'episodes') = 'array' then jsonb_array_length(data->'episodes') else 0 end
  ) stored,
  komi_extra_episode_count integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.anime_catalog enable row level security;
create policy "fixture catalog read" on public.anime_catalog for select to anon, authenticated using (true);
grant select on public.anime_catalog to anon, authenticated;
grant all on public.anime_catalog to service_role;

-- Allow only the local test administrator to seed the notification control row.
grant select, insert on public.komi_notifications to service_role;
grant usage, select on sequence public.komi_notifications_id_seq to service_role;
