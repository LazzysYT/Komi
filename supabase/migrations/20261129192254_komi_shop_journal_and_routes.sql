begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create schema komi_perks_private;
revoke all on schema komi_perks_private from public,anon,authenticated;
grant usage on schema komi_perks_private to anon,authenticated;

create table komi_perks_private.wishes (
 user_id uuid not null references auth.users(id) on delete cascade,
 item_id text not null,
 created_at timestamptz not null default now(),
 primary key(user_id,item_id),
 check(char_length(item_id) between 1 and 64)
);
alter table komi_perks_private.wishes enable row level security;
revoke all on komi_perks_private.wishes from public,anon,authenticated;

create function komi_perks_private.verified_actor()
returns uuid language sql stable security definer set search_path=''
as $$ select id from auth.users where id=auth.uid() and deleted_at is null and is_anonymous is not true $$;
revoke all on function komi_perks_private.verified_actor() from public,anon,authenticated;

create function komi_perks_private.wishlist(p_action text,p_target uuid,p_item text,p_wanted boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 actor uuid:=komi_perks_private.verified_actor();
 target uuid:=coalesce(p_target,actor);
begin
 if actor is null then raise exception 'Verified account required' using errcode='42501'; end if;
 if target<>actor and (not exists(select 1 from public.komi_friendships
    where user_a=least(actor,target) and user_b=greatest(actor,target)) or
    not exists(select 1 from auth.users where id=target and deleted_at is null and is_anonymous is not true)) then
   raise exception 'Wishlist available to friends' using errcode='42501';
 end if;
 if p_action='save' then
   if target<>actor then raise exception 'Wishlist owner required' using errcode='42501'; end if;
   if p_item is null or p_wanted is null or length(p_item)>64
   then raise exception 'Invalid cosmetic wish' using errcode='22023'; end if;
   perform pg_advisory_xact_lock(hashtextextended('komi:wishlist:'||actor::text,0));
   if p_wanted then
     if not (p_item in ('set:anime-ghoul','set:anime-jujutsu','set:anime-shadow','set:anime-demon',
       'set:anime-chainsaw','set:anime-pirate','set:anime-death','set:anime-bleach','set:anime-cyber')
       or (split_part(p_item,'_',1)='frame' and exists(
         select 1 from komi_private.shop_item_prices where item_id=p_item))) then
       raise exception 'Invalid cosmetic wish' using errcode='22023';
     end if;
     if not exists(select 1 from komi_perks_private.wishes where user_id=actor and item_id=p_item) then
       if (select count(*) from komi_perks_private.wishes where user_id=actor)>=40
       then raise exception 'Wishlist limit' using errcode='22023'; end if;
       insert into komi_perks_private.wishes(user_id,item_id) values(actor,p_item);
     end if;
   else
     delete from komi_perks_private.wishes where user_id=actor and item_id=p_item;
   end if;
 elsif p_action is distinct from 'read' then
   raise exception 'Invalid wishlist action' using errcode='22023';
 end if;
 return coalesce((select jsonb_agg(item_id order by created_at desc,item_id)
    from komi_perks_private.wishes where user_id=target),'[]'::jsonb);
end;
$$;
revoke all on function komi_perks_private.wishlist(text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function komi_perks_private.wishlist(text,uuid,text,boolean) to authenticated;
create function public.komi_shop_wishlist(p_action text,p_target uuid default null,p_item text default null,p_wanted boolean default null)
returns jsonb language sql security invoker set search_path=''
as $$ select komi_perks_private.wishlist(p_action,p_target,p_item,p_wanted) $$;
revoke all on function public.komi_shop_wishlist(text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.komi_shop_wishlist(text,uuid,text,boolean) to authenticated;

-- Existing gift RPC, receipt, daily limit and authoritative unit price also apply to these products.
update komi_private.shop_item_prices set giftable=true
where (tradeable and split_part(item_id,'_',1)='frame') or item_id in
 ('frame_saw','mascot_pochita','name_red_strokes','overlay_industrial',
  'frame_treasure_compass','title_ocean_pirate','showcase_treasure_map','icon_gold_seal',
  'frame_black_feathers','plate_notebook','name_handwritten','title_justice',
  'frame_spirit_blade','overlay_white_spirits','icon_shinigami_seal','title_bankai',
  'frame_night_machine','icon_digital_seal','overlay_cybernetic');

create table komi_perks_private.activity (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('wallet','credit','purchase','gift_sent','gift_received','trade')),
 delta bigint not null,
 item_id text,
 other_item_id text,
 event_at timestamptz not null,
 offer_date boolean not null default false,
 xact xid8
);
alter table komi_perks_private.activity enable row level security;
revoke all on komi_perks_private.activity from public,anon,authenticated;
create index komi_perks_activity_owner_time on komi_perks_private.activity(user_id,event_at desc,id desc);
create index komi_perks_activity_owner_tx on komi_perks_private.activity(user_id,xact) where xact is not null;
create unique index komi_perks_activity_wallet_tx on komi_perks_private.activity(user_id,xact) where kind='wallet';

create function komi_perks_private.record_activity()
returns trigger language plpgsql security definer set search_path=''
as $$
declare change bigint; tx xid8:=pg_current_xact_id();
begin
 case tg_argv[0]
 when 'wallet' then
   change:=new.balance - case when tg_op='UPDATE' then old.balance else 0 end;
   if change<>0 then
     insert into komi_perks_private.activity as a(user_id,kind,delta,event_at,xact)
     values(new.user_id,'wallet',change,clock_timestamp(),tx)
     on conflict(user_id,xact) where kind='wallet'
     do update set delta=a.delta+excluded.delta,event_at=excluded.event_at;
   end if;
 when 'ledger' then
   if new.delta<>0 then
     insert into komi_perks_private.activity(user_id,kind,delta,item_id,event_at,xact)
     values(new.user_id,'credit',new.delta,new.reason,new.created_at,tx);
   end if;
 when 'premium' then
   if new.price>0 and new.acquisition='purchase' then
     insert into komi_perks_private.activity(user_id,kind,delta,item_id,event_at,xact)
     values(new.user_id,'purchase',-new.price,new.item_id,new.purchased_at,tx);
   end if;
 when 'extras' then
   insert into komi_perks_private.activity(user_id,kind,delta,item_id,event_at,xact)
   values(new.user_id,'purchase',-new.price,new.item_id,new.purchased_at,tx);
 when 'legacy' then
   change:=case new.item_id when 'viewer' then 1 when 'explorer' then 3 when 'collector' then 5 end;
   if change is not null then
     insert into komi_perks_private.activity(user_id,kind,delta,item_id,event_at,xact)
     values(new.user_id,'purchase',-change,new.item_id,new.purchased_at,tx);
   end if;
 when 'consumable' then
   insert into komi_perks_private.activity(user_id,kind,delta,item_id,event_at,xact)
   values(new.user_id,'purchase',-new.price,new.kind,new.created_at,tx);
 when 'pack' then
   if new.paid_cost>0 then
     insert into komi_perks_private.activity(user_id,kind,delta,item_id,event_at,xact)
     values(new.user_id,'purchase',-new.paid_cost,'pack:'||new.series_id,new.created_at,tx);
   end if;
 when 'gift' then
   insert into komi_perks_private.activity(user_id,kind,delta,item_id,event_at,xact)
   values(new.sender_id,'gift_sent',-new.price,new.item_id,new.created_at,tx),
         (new.recipient_id,'gift_received',0,new.item_id,new.created_at,tx);
 when 'trade' then
   insert into komi_perks_private.activity(user_id,kind,delta,item_id,other_item_id,event_at,xact)
   values(new.sender,'trade',0,new.offered,new.wanted,clock_timestamp(),tx),
         (new.recipient,'trade',0,new.wanted,new.offered,clock_timestamp(),tx);
 end case;
 return new;
end;
$$;
revoke all on function komi_perks_private.record_activity() from public,anon,authenticated;

create trigger komi_activity_wallet after insert or update of balance on public.komi_anicoin_wallets
for each row execute function komi_perks_private.record_activity('wallet');
create trigger komi_activity_ledger after insert on public.komi_anicoin_ledger
for each row execute function komi_perks_private.record_activity('ledger');
create trigger komi_activity_legacy after insert on public.komi_anicoin_purchases
for each row execute function komi_perks_private.record_activity('legacy');
create trigger komi_activity_premium after insert on komi_private.premium_store_purchases
for each row execute function komi_perks_private.record_activity('premium');
create trigger komi_activity_gift after insert on komi_private.shop_gifts
for each row execute function komi_perks_private.record_activity('gift');
create trigger komi_activity_consumable after insert on komi_private.shop_consumable_orders
for each row execute function komi_perks_private.record_activity('consumable');
create trigger komi_activity_extras after insert on komi_profile_extras_private.purchases
for each row execute function komi_perks_private.record_activity('extras');
create trigger komi_activity_pack after insert on komi_collection_private.series_unlocks
for each row execute function komi_perks_private.record_activity('pack');
create trigger komi_activity_trade after update of status on komi_private.shop_cosmetic_trades
for each row when(old.status is distinct from new.status and new.status='accepted')
execute function komi_perks_private.record_activity('trade');

-- Preserve only recorded activity and avoid assigning an old purchase to a later recipient.
insert into komi_perks_private.activity(user_id,kind,delta,item_id,event_at)
select user_id,'credit',delta,reason,created_at from public.komi_anicoin_ledger where delta<>0
union all
select p.user_id,'purchase',-p.price,p.item_id,p.purchased_at from komi_private.premium_store_purchases p
where p.price>0 and p.acquisition='purchase' and not exists(
 select 1 from komi_private.shop_cosmetic_trades t where t.status='accepted'
 and
 ((t.sender=p.user_id and t.wanted=p.item_id) or (t.recipient=p.user_id and t.offered=p.item_id)))
union all
select user_id,'purchase',-price,item_id,purchased_at from komi_profile_extras_private.purchases
union all
select user_id,'purchase',case item_id when 'viewer' then -1 when 'explorer' then -3 else -5 end,item_id,purchased_at
from public.komi_anicoin_purchases where item_id in ('viewer','explorer','collector')
union all
select user_id,'purchase',-price,kind,created_at from komi_private.shop_consumable_orders
union all
select user_id,'purchase',-paid_cost,'pack:'||series_id,created_at from komi_collection_private.series_unlocks where paid_cost>0
union all
select sender_id,'gift_sent',-price,item_id,created_at from komi_private.shop_gifts
union all
select recipient_id,'gift_received',0,item_id,created_at from komi_private.shop_gifts;
insert into komi_perks_private.activity(user_id,kind,delta,item_id,other_item_id,event_at,offer_date)
select sender,'trade',0,offered,wanted,created_at,true from komi_private.shop_cosmetic_trades where status='accepted'
union all
select recipient,'trade',0,wanted,offered,created_at,true from komi_private.shop_cosmetic_trades where status='accepted';

create function komi_perks_private.read_history(p_before_id bigint)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare actor uuid:=komi_perks_private.verified_actor(); cursor_at timestamptz;
begin
 if actor is null then raise exception 'Verified account required' using errcode='42501'; end if;
 if p_before_id is not null then
   select event_at into cursor_at from komi_perks_private.activity where id=p_before_id and user_id=actor;
   if cursor_at is null then raise exception 'Invalid history cursor' using errcode='22023'; end if;
 end if;
 return coalesce((
   select jsonb_agg(jsonb_build_object('id',r.id::text,'kind',case when r.kind='wallet' then
       case when r.amount>0 then 'credit' else 'spend' end else r.kind end,
       'delta',r.amount,'item',r.item_id,'other',r.other_item_id,'at',r.event_at,'offer_date',r.offer_date)
       order by r.event_at desc,r.id desc)
   from (
     select a.*, amount.value as amount from komi_perks_private.activity a
     cross join lateral (
       select a.delta-case when a.kind='wallet' then coalesce((
         select sum(known.delta) from komi_perks_private.activity known
         where known.user_id=a.user_id and known.xact=a.xact and known.kind<>'wallet'),0)
         else 0 end as value
     ) amount
     where a.user_id=actor and (cursor_at is null or (a.event_at,a.id)<(cursor_at,p_before_id))
       and (a.kind<>'wallet' or amount.value<>0)
     order by a.event_at desc,a.id desc limit 26
   ) r
 ),'[]'::jsonb);
end;
$$;
revoke all on function komi_perks_private.read_history(bigint) from public,anon,authenticated;
grant execute on function komi_perks_private.read_history(bigint) to authenticated;
create function public.komi_anicoin_history(p_before_id bigint default null)
returns jsonb language sql stable security invoker set search_path=''
as $$ select komi_perks_private.read_history(p_before_id) $$;
revoke all on function public.komi_anicoin_history(bigint) from public,anon,authenticated;
grant execute on function public.komi_anicoin_history(bigint) to authenticated;

create table komi_perks_private.routes (
 id text primary key, label text not null, description text not null, stamp text not null,
 palette text not null check(palette in ('festival','starlight')), sort_order int not null unique
);
create table komi_perks_private.route_steps (
 route_id text not null references komi_perks_private.routes(id) on delete cascade,
 sort_order int not null,
 anime_id bigint not null, season int not null default 1, episode_index int not null default 0,
 primary key(route_id,sort_order),
 unique(route_id,anime_id),
 check(anime_id>0 and season>0 and episode_index>=0)
);
create table komi_perks_private.route_stamps (
 user_id uuid not null references auth.users(id) on delete cascade,
 route_id text not null references komi_perks_private.routes(id),
 awarded_at timestamptz not null default now(),
 primary key(user_id,route_id)
);
alter table komi_perks_private.routes enable row level security;
alter table komi_perks_private.route_steps enable row level security;
alter table komi_perks_private.route_stamps enable row level security;
revoke all on komi_perks_private.routes,komi_perks_private.route_steps,komi_perks_private.route_stamps from public,anon,authenticated;

insert into komi_perks_private.routes values
 ('summer-shorts','Летний фестиваль короткого метра','Три коротких фильма о летних встречах, дожде и маленьких чудесах.','Печать летнего кино','festival',1),
 ('other-worlds','Законы других миров','Три фильма, в которых герои по-новому открывают время, гравитацию и океан.','Печать путешественника','starlight',2);
insert into komi_perks_private.route_steps(route_id,sort_order,anime_id) values
 ('summer-shorts',1,10408),('summer-shorts',2,16782),('summer-shorts',3,14349),
 ('other-worlds',1,2236),('other-worlds',2,12477),('other-worlds',3,37981);
do $$
begin
 if exists(select 1 from komi_perks_private.route_steps s
   left join public.anime_catalog a on a.shikimori_id=s.anime_id
   where a.sync_status is distinct from 'synced' or
     case when jsonb_typeof(a.data->'episodes')='array' then jsonb_array_length(a.data->'episodes')<>1 else true end)
 then raise exception 'A festival title is missing or unavailable'; end if;
end;
$$;

create function komi_perks_private.collection_routes(p_action text,p_route text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=komi_perks_private.verified_actor();
begin
 if p_action='claim' then
   if actor is null then raise exception 'Verified account required' using errcode='42501'; end if;
   if not exists(select 1 from komi_perks_private.route_steps where route_id=p_route)
   then raise exception 'Unknown route' using errcode='22023'; end if;
   if exists(select 1 from komi_perks_private.route_steps s where s.route_id=p_route and not exists(
     select 1 from public.komi_watched_episodes w where w.user_id=actor and w.anime_id=s.anime_id
       and w.season=s.season and w.episode_index=s.episode_index))
   then raise exception 'Complete each route step first' using errcode='22023'; end if;
   insert into komi_perks_private.route_stamps(user_id,route_id) values(actor,p_route) on conflict do nothing;
 elsif p_action is distinct from 'read' then
   raise exception 'Invalid route action' using errcode='22023';
 end if;
 return coalesce((
   select jsonb_agg(jsonb_build_object('id',r.id,'label',r.label,'description',r.description,
     'stamp',r.stamp,'palette',r.palette,'earned_at',e.awarded_at,
     'steps',coalesce((
       select jsonb_agg(jsonb_build_object('anime_id',s.anime_id,'title',coalesce(a.data->>'title','Тайтл недоступен'),
        'poster',a.data->>'poster','season',s.season,'available',coalesce(a.sync_status='synced',false),
        'done',w.user_id is not null) order by s.sort_order)
       from komi_perks_private.route_steps s
       left join public.anime_catalog a on a.shikimori_id=s.anime_id
       left join public.komi_watched_episodes w on w.user_id=actor and w.anime_id=s.anime_id and
           w.season=s.season and w.episode_index=s.episode_index
       where s.route_id=r.id
     ),'[]'::jsonb)) order by r.sort_order)
   from komi_perks_private.routes r
   left join komi_perks_private.route_stamps e on e.route_id=r.id and e.user_id=actor
 ),'[]'::jsonb);
end;
$$;
revoke all on function komi_perks_private.collection_routes(text,text) from public,anon,authenticated;
grant execute on function komi_perks_private.collection_routes(text,text) to anon,authenticated;
create function public.komi_collection_routes(p_action text default 'read',p_route text default null)
returns jsonb language sql security invoker set search_path=''
as $$ select komi_perks_private.collection_routes(p_action,p_route) $$;
revoke all on function public.komi_collection_routes(text,text) from public,anon,authenticated;
grant execute on function public.komi_collection_routes(text,text) to anon,authenticated;

create function komi_perks_private.profile_stamps(p_username text)
returns jsonb language sql stable security definer set search_path=''
as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'label',r.stamp,'palette',r.palette,'earned_at',e.awarded_at)
     order by e.awarded_at desc,r.id),'[]'::jsonb)
 from public.komi_profiles p
 join komi_perks_private.route_stamps e on e.user_id=p.user_id
 join komi_perks_private.routes r on r.id=e.route_id
 where p.username=p_username and komi_perks_private.verified_actor() is not null
   and (p.user_id=auth.uid() or public.komi_is_profile_visible(p.user_id))
$$;
revoke all on function komi_perks_private.profile_stamps(text) from public,anon,authenticated;
grant execute on function komi_perks_private.profile_stamps(text) to authenticated;
create function public.komi_profile_route_stamps(p_username text)
returns jsonb language sql stable security invoker set search_path=''
as $$ select komi_perks_private.profile_stamps(p_username) $$;
revoke all on function public.komi_profile_route_stamps(text) from public,anon,authenticated;
grant execute on function public.komi_profile_route_stamps(text) to authenticated;

create function public.komi_shop_perks_revision()
returns text language sql immutable security invoker set search_path=''
as $$ select '20261129-shop-journal-routes'::text $$;
revoke all on function public.komi_shop_perks_revision() from public,anon,authenticated;
grant execute on function public.komi_shop_perks_revision() to anon,authenticated;
commit;
