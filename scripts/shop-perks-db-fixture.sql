\set ON_ERROR_STOP on
-- Run after the animated shop and Amimagazin fixtures in a disposable database.
create table public.komi_anicoin_ledger (
 id bigint generated always as identity primary key,user_id uuid not null,delta int not null,reason text not null,created_at timestamptz not null default now()
);
create table public.komi_anicoin_purchases (user_id uuid not null,item_id text not null,purchased_at timestamptz not null default now());
alter table komi_private.premium_store_purchases add column acquisition text not null default 'purchase';
alter table komi_private.premium_store_purchases add column purchased_at timestamptz not null default now();
create table komi_private.shop_gifts (id bigint generated always as identity primary key,sender_id uuid not null,recipient_id uuid not null,item_id text not null,price int not null,note text not null default '',created_at timestamptz not null default now());
create table komi_private.shop_consumable_orders(user_id uuid not null,kind text not null,price int not null,created_at timestamptz not null default now());
create schema komi_profile_extras_private;
create table komi_profile_extras_private.purchases(user_id uuid not null,item_id text not null,price int not null,purchased_at timestamptz not null default now());
create schema komi_collection_private;
create table komi_collection_private.series_unlocks(user_id uuid not null,series_id text not null,paid_cost int,created_at timestamptz not null default now());
create table public.anime_catalog(shikimori_id bigint primary key,data jsonb not null,sync_status text not null);
insert into public.anime_catalog
select id,jsonb_build_object('title','Film '||id,'episodes',jsonb_build_array(jsonb_build_object('season',1,'number',1))),'synced'
from unnest(array[10408,16782,14349,2236,12477,37981]) id;
create table public.komi_profiles(user_id uuid primary key,username text not null unique);
insert into public.komi_profiles values
 ('00000000-0000-0000-0000-000000000011','alice'),('00000000-0000-0000-0000-000000000012','ben');
create table komi_private.user_privacy(user_id uuid primary key,hide_profile boolean not null default false);
create function public.komi_is_profile_visible(p_user uuid) returns boolean language sql stable security definer set search_path=''
as $$ select not exists(select 1 from komi_private.user_privacy p where p.user_id=p_user and p.hide_profile) $$;
\ir ../supabase/migrations/20261112135133_private_watched_episode_markers.sql
insert into public.komi_anicoin_ledger(user_id,delta,reason)
values('00000000-0000-0000-0000-000000000011',10,'promo_anicoin_code');
\ir ../supabase/migrations/20261129192254_komi_shop_journal_and_routes.sql

select set_config('request.jwt.claim.sub','',false);
set role anon;
do $$ begin
 if public.komi_shop_perks_revision()<>'20261129-shop-journal-routes' then raise exception 'Incorrect revision';end if;
 if jsonb_array_length(public.komi_collection_routes())<>2 then raise exception 'Guest routes missing';end if;
 begin perform public.komi_collection_routes('claim','summer-shorts');raise exception 'Anonymous claim allowed';exception when insufficient_privilege then null;end;
 begin perform public.komi_anicoin_history();raise exception 'Anonymous history allowed';exception when insufficient_privilege then null;end;
 begin perform public.komi_shop_wishlist('read');raise exception 'Anonymous wish read allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$ declare y jsonb; begin
 perform public.komi_shop_wishlist('save',p_item=>'frame_torii',p_wanted=>true);
 perform public.komi_shop_wishlist('save',p_item=>'set:anime-cyber',p_wanted=>true);
 y:=public.komi_shop_wishlist('save',p_item=>'frame_torii',p_wanted=>true);
 if jsonb_array_length(y)<>2 or not y ?& array['frame_torii','set:anime-cyber'] then raise exception 'Wishes not idempotent: %',y;end if;
 begin perform public.komi_shop_wishlist('save',p_item=>'bogus',p_wanted=>true);
 raise exception 'Unrecognized wishlist target';exception when invalid_parameter_value then null;end;
 if not exists(select 1 from jsonb_array_elements(public.komi_anicoin_history()) as row where row->>'item'='promo_anicoin_code' and (row->>'delta')::int=10)
 then raise exception 'Existing credit missing';end if;
 begin perform public.komi_collection_routes('claim','summer-shorts');raise exception 'Incomplete route awarded';exception when invalid_parameter_value then null;end;
 insert into public.komi_watched_episodes(user_id,anime_id,season,episode_index)
 select auth.uid(),id,1,0 from unnest(array[10408,16782,14349]) id;
 y:=public.komi_collection_routes('claim','summer-shorts');
 if y#>>'{0,earned_at}' is null then raise exception 'Completed route should earn a stamp';end if;
 if (public.komi_collection_routes('claim','summer-shorts')#>>'{0,earned_at}') is distinct from (y#>>'{0,earned_at}')
 then raise exception 'Second claim changed the award';end if;
 perform public.komi_premium_store('buy','frame_phoenix');
end $$;
reset role;

-- Model the existing immutable source rows and the wallet transactions behind them.
do $$ declare a uuid:='00000000-0000-0000-0000-000000000011'; b uuid:='00000000-0000-0000-0000-000000000012';begin
 update public.komi_anicoin_wallets set balance=balance+12 where user_id=a;
 insert into public.komi_anicoin_ledger(user_id,delta,reason) values(a,9,'watch');
 update public.komi_anicoin_wallets set balance=balance-10 where user_id=a;
 insert into komi_private.shop_gifts(sender_id,recipient_id,item_id,price) values(a,b,'frame_torii',10);
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$ declare y jsonb:=public.komi_anicoin_history(); begin
 if not exists(select 1 from jsonb_array_elements(y) as row where row->>'item'='frame_phoenix' and (row->>'delta')::int=-75)
    or exists(select 1 from jsonb_array_elements(y) as row where row->>'kind'='spend' and (row->>'delta')::int=-75)
 then raise exception 'Purchase receipt missing or duplicated: %',y;end if;
 if not exists(select 1 from jsonb_array_elements(y) as row where row->>'kind'='gift_sent' and (row->>'delta')::int=-10)
 or not exists(select 1 from jsonb_array_elements(y) as row where row->>'kind'='credit' and (row->>'delta')::int=3 and row->>'item' is null)
 or not exists(select 1 from jsonb_array_elements(y) as row where row->>'item'='watch' and (row->>'delta')::int=9)
 then raise exception 'Ledger or unmatched balance credit missing: %',y;end if;
 if not exists(select 1 from jsonb_array_elements(y) as row where row->>'kind'='trade' and row->>'other'='plate_manga_bubble' and row->>'offer_date'='true')
 then raise exception 'Historical trade date missing: %',y;end if;
 perform set_config('fixture.history_alice',(y->0->>'id'),false);
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000012',false);
do $$ declare y jsonb;begin
 y:=public.komi_shop_wishlist('read','00000000-0000-0000-0000-000000000011');
 if not y ?& array['frame_torii','set:anime-cyber'] then raise exception 'Friend cannot read wishes';end if;
 begin perform public.komi_shop_wishlist('save','00000000-0000-0000-0000-000000000011','frame_torii',false);
 raise exception 'Friend wrote someone else wishlist';exception when insufficient_privilege then null;end;
 begin perform public.komi_anicoin_history(current_setting('fixture.history_alice')::bigint);
 raise exception 'Accepted another actor history cursor';exception when invalid_parameter_value then null;end;
 if jsonb_array_length(public.komi_profile_route_stamps('alice'))<>1 then raise exception 'Profile stamp missing';end if;
 if not exists(select 1 from jsonb_array_elements(public.komi_anicoin_history()) as row
   where row->>'kind'='gift_received' and (row->>'delta')::int=0) then raise exception 'Gift receipt missing';end if;
end $$;
reset role;
insert into komi_private.user_privacy values('00000000-0000-0000-0000-000000000011',true);
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000013',false);
do $$ begin
 begin perform public.komi_shop_wishlist('read','00000000-0000-0000-0000-000000000011');
 raise exception 'Non-friend can read wishes';exception when insufficient_privilege then null;end;
 if jsonb_array_length(public.komi_profile_route_stamps('alice'))<>0 then raise exception 'Hidden profile leaked a stamp';end if;
end $$;
reset role;
select 'PASS: friend-only wishlists; exact, private activity; watch-marker stamps with privacy and idempotent award' as result;
