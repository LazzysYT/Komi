-- Additive mini-card effects. Keep original v1 revisions and RPC callers compatible.
-- Deployment order: apply profile-extras-v1.sql (and its existing prerequisites)
-- before applying this file. An installation already on v1 should not rerun v1.
begin;
set local lock_timeout='5s';
set local statement_timeout='25s';

do $prerequisite$
begin
 if to_regclass('komi_profile_extras_private.products') is null
  or to_regprocedure('komi_profile_extras_private.action(text,jsonb)') is null
  or to_regprocedure('public.komi_profile_extras(text,jsonb)') is null then
  raise exception 'Install docs/profile-extras-v1.sql and its prerequisites before v2';
 end if;
end
$prerequisite$;
insert into komi_profile_extras_private.products(id,kind,cost) values
 ('friend_fx_koi','effect',20),
 ('friend_fx_pulse','effect',25),
 ('friend_fx_film','effect',30)
on conflict (id) do nothing;

do $ready$
begin
 if exists(
  select 1 from (values ('friend_fx_koi',20),('friend_fx_pulse',25),('friend_fx_film',30)) e(id,cost)
  left join komi_profile_extras_private.products p using(id)
  where p.kind is distinct from 'effect' or p.cost is distinct from e.cost
 ) then raise exception 'Mini-card effect prices do not match release'; end if;
end
$ready$;

-- This invoker wrapper keeps the existing authoritative action, RLS, grants, wallet
-- locks, and return shape. Older clients disregard this additive metadata.
create or replace function public.komi_profile_extras(p_action text,p_args jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path='' as $fn$
 select case when p_action in ('read','buy','equip','claim','pin','save_card')
  then komi_profile_extras_private.action(p_action,p_args) ||
   pg_catalog.jsonb_build_object('friend_effects_revision','20261130-mini-card-effects')
  else komi_profile_extras_private.action(p_action,p_args) end
$fn$;
revoke all on function public.komi_profile_extras(text,jsonb) from public,anon,authenticated;
grant execute on function public.komi_profile_extras(text,jsonb) to authenticated;
commit;
