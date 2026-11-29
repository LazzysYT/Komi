-- AniCoin catalog, profile frame designs and friend-to-friend cosmetic exchanges.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create temporary table amimagazin_prices (
 item_id text primary key, cost integer not null, tradeable boolean not null
) on commit drop;
insert into pg_temp.amimagazin_prices values
 ('frame_torii',25,true),
 ('frame_origami',25,true),
 ('frame_raven_wings',35,true),
 ('frame_timekeeper',40,true),
 ('frame_golden_koi',35,true),
 ('frame_checkmate',35,true),
 ('frame_sky_smith',40,true),
 ('frame_kintsugi',30,true),
 ('frame_grimoire',50,true),
 ('frame_crimson_threads',35,true),
 ('frame_marionette',50,true),
 ('frame_seraph',55,true),
 ('frame_pirate_king',55,true),
 ('frame_clockwork_heart',60,true),
 ('frame_last_panel',70,true),
 ('frame_phoenix',75,true),
 ('plate_manga_bubble',10,true),
 ('plate_letter',15,true),
 ('plate_isekai',20,true),
 ('plate_edge',25,true),
 ('frame_saw',25,false),
 ('mascot_pochita',15,false),
 ('name_red_strokes',10,false),
 ('overlay_industrial',15,false),
 ('frame_treasure_compass',25,false),
 ('title_ocean_pirate',15,false),
 ('showcase_treasure_map',20,false),
 ('icon_gold_seal',10,false),
 ('frame_black_feathers',25,false),
 ('plate_notebook',10,false),
 ('name_handwritten',15,false),
 ('title_justice',10,false),
 ('frame_spirit_blade',25,false),
 ('overlay_white_spirits',15,false),
 ('icon_shinigami_seal',10,false),
 ('title_bankai',15,false),
 ('frame_night_machine',25,false),
 ('icon_digital_seal',10,false),
 ('overlay_cybernetic',25,false);

do $extend$
declare slot record; old_check text; validated boolean; ids text[];
begin
 for slot in
   select 'komi_private.premium_store_purchases'::regclass as relation,
          'premium_store_purchases_item_id_check' as constraint_name,'item_id' as field
   union all
   select 'public.komi_premium_cosmetic_equips'::regclass,
          'komi_premium_cosmetic_equips_'||kind||'_id_check',kind||'_id'
   from (select distinct split_part(item_id,'_',1) as kind from pg_temp.amimagazin_prices) categories
 loop
   execute format('lock table %s in access exclusive mode',slot.relation);
   select pg_get_expr(conbin,conrelid),convalidated into old_check,validated
   from pg_constraint where conrelid=slot.relation and conname=slot.constraint_name and contype='c';
   if old_check is null or validated is not true then
     raise exception 'Missing or invalid cosmetic constraint: %',slot.constraint_name;
   end if;
   select array_agg(item_id order by item_id) into ids from pg_temp.amimagazin_prices
     where slot.field='item_id' or slot.field=split_part(item_id,'_',1)||'_id';
   execute format('alter table %s drop constraint %I, add constraint %I check ((%s) or %I = any (%L::text[]))',
     slot.relation,slot.constraint_name,slot.constraint_name,old_check,slot.field,ids);
 end loop;
end;
$extend$;

alter table komi_private.shop_item_prices add column tradeable boolean not null default false;
insert into komi_private.shop_item_prices(item_id,cost,giftable,tradeable)
select item_id,cost,false,tradeable from pg_temp.amimagazin_prices on conflict(item_id) do nothing;
do $verify$
begin
 if exists(select 1 from pg_temp.amimagazin_prices expected
   left join komi_private.shop_item_prices actual using(item_id)
   where actual.cost is distinct from expected.cost or actual.giftable is distinct from false
     or actual.tradeable is distinct from expected.tradeable) then
   raise exception 'AniCoin catalog price or eligibility mismatch';
 end if;
end;
$verify$;

create schema komi_shop_wave_private;
revoke all on schema komi_shop_wave_private from public,anon,authenticated;
grant usage on schema komi_shop_wave_private to authenticated;

alter table public.komi_premium_cosmetic_equips add column frame_design jsonb;
alter table public.komi_premium_cosmetic_equips add constraint komi_shop_frame_design_check
check (frame_design is null or (
 frame_id is null and jsonb_typeof(frame_design)='object'
 and frame_design - array['rim','detail','particles'] = '{}'::jsonb
 and frame_design->>'rim' in ('silk','porcelain','mechanical')
 and frame_design->>'detail' in ('none','cranes','wings','gears')
 and frame_design->>'particles' in ('none','sparks','mist','stars')
) is true);
grant select(frame_design) on public.komi_premium_cosmetic_equips to anon,authenticated;

create function komi_private.clear_custom_frame()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.frame_id is not null then new.frame_design=null; end if;
 return new;
end $$;
revoke all on function komi_private.clear_custom_frame() from public,anon,authenticated;
create trigger komi_clear_custom_frame before update of frame_id on public.komi_premium_cosmetic_equips
for each row execute function komi_private.clear_custom_frame();

create function komi_shop_wave_private.save_shop_frame_design(p_design jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if not exists(select 1 from auth.users where id=actor and deleted_at is null and is_anonymous is not true)
 then raise exception 'Verified account required' using errcode='42501'; end if;
 insert into public.komi_anicoin_wallets(user_id) values(actor) on conflict do nothing;
 perform 1 from public.komi_anicoin_wallets where user_id=actor for update;
 if p_design is null then
   update public.komi_premium_cosmetic_equips set frame_design=null,updated_at=now()
   where user_id=actor and frame_design is not null;
 else
   insert into public.komi_premium_cosmetic_equips(user_id,frame_id,frame_design)
   values(actor,null,p_design) on conflict(user_id) do update
     set frame_id=null,frame_design=excluded.frame_design,updated_at=now();
 end if;
end $$;
revoke all on function komi_shop_wave_private.save_shop_frame_design(jsonb) from public,anon,authenticated;
grant execute on function komi_shop_wave_private.save_shop_frame_design(jsonb) to authenticated;
create function public.komi_shop_frame_design(p_design jsonb)
returns void language sql security invoker set search_path=''
as $$ select komi_shop_wave_private.save_shop_frame_design(p_design) $$;
revoke all on function public.komi_shop_frame_design(jsonb) from public,anon,authenticated;
grant execute on function public.komi_shop_frame_design(jsonb) to authenticated;

create table komi_private.shop_cosmetic_trades (
 id uuid primary key default gen_random_uuid(),
 sender uuid not null references auth.users(id) on delete cascade,
 recipient uuid not null references auth.users(id) on delete cascade,
 offered text not null references komi_private.shop_item_prices(item_id),
 wanted text not null references komi_private.shop_item_prices(item_id),
 status text not null default 'pending' check (status in ('pending','accepted','rejected','cancelled')),
 expires_at timestamptz not null default (now()+interval '7 days'),
 created_at timestamptz not null default now(),
 check (sender<>recipient and offered<>wanted)
);
create index shop_cosmetic_trades_sender on komi_private.shop_cosmetic_trades(sender,created_at desc);
create index shop_cosmetic_trades_recipient on komi_private.shop_cosmetic_trades(recipient,created_at desc);
alter table komi_private.shop_cosmetic_trades enable row level security;
revoke all on komi_private.shop_cosmetic_trades from public,anon,authenticated;

create function komi_shop_wave_private.shop_cosmetic_trade(p_action text,p_trade uuid,p_friend uuid,p_offered text,p_wanted text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 offer komi_private.shop_cosmetic_trades%rowtype;
 partner uuid;
 target_status text;
begin
 if not exists(select 1 from auth.users where id=actor and deleted_at is null and is_anonymous is not true)
 then raise exception 'Verified account required' using errcode='42501'; end if;
 if p_action='read' then
   return coalesce((select jsonb_agg(
     jsonb_build_object('id',t.id,'incoming',t.recipient=actor,
       'friend',case when t.sender=actor then t.recipient else t.sender end,
       'offered',t.offered,'wanted',t.wanted,
       'status',case when t.status='pending' and t.expires_at<=now() then 'expired' else t.status end,
       'expires_at',t.expires_at) order by t.created_at desc,t.id)
    from (select * from komi_private.shop_cosmetic_trades
      where sender=actor or recipient=actor order by created_at desc,id limit 50) t),'[]'::jsonb);
 end if;

 if p_action='send' then
   partner=p_friend;
 elsif p_action in ('accept','reject','cancel') then
   select * into offer from komi_private.shop_cosmetic_trades where id=p_trade
     and (case when p_action='cancel' then sender=actor else recipient=actor end) for update;
   if not found then raise exception 'Trade unavailable' using errcode='42501'; end if;
   target_status=case p_action when 'accept' then 'accepted' when 'reject' then 'rejected' else 'cancelled' end;
   if offer.status=target_status then return jsonb_build_object('id',offer.id,'status',offer.status); end if;
   if offer.status<>'pending' or offer.expires_at<=now()
   then raise exception 'Trade closed' using errcode='22023'; end if;
   if p_action in ('reject','cancel') then
     update komi_private.shop_cosmetic_trades set status=target_status where id=offer.id;
     return jsonb_build_object('id',offer.id,'status',target_status);
   end if;
   partner=offer.sender;
 else
   raise exception 'Unsupported trade action' using errcode='22023';
 end if;

 if partner=actor or not exists(select 1 from auth.users where id=partner and deleted_at is null and is_anonymous is not true)
 then raise exception 'Friend unavailable' using errcode='42501'; end if;
 -- The same locks serialize ownership changes with the existing shop cart and equip transaction.
 insert into public.komi_anicoin_wallets(user_id)
   select id from (values(actor),(partner)) accounts(id) order by id on conflict do nothing;
 perform 1 from public.komi_anicoin_wallets where user_id in (actor,partner) order by user_id for update;
 perform 1 from public.komi_friendships
   where (user_a=actor and user_b=partner) or (user_a=partner and user_b=actor) for key share;
 if not found then raise exception 'Confirmed friends required' using errcode='42501'; end if;

 if p_action='send' then
   if p_offered=p_wanted or (select count(*) from komi_private.shop_item_prices
       where tradeable and item_id in (p_offered,p_wanted))<>2
   then raise exception 'Choose two eligible cosmetics' using errcode='22023'; end if;
   if not exists(select 1 from komi_private.premium_store_purchases where user_id=actor and item_id=p_offered)
     or exists(select 1 from komi_private.premium_store_purchases where user_id=actor and item_id=p_wanted)
   then raise exception 'Your inventory has changed' using errcode='22023'; end if;
   select * into offer from komi_private.shop_cosmetic_trades where sender=actor and recipient=partner
     and offered=p_offered and wanted=p_wanted and status='pending' and expires_at>now();
   if found then return jsonb_build_object('id',offer.id,'status',offer.status); end if;
   if (select count(*) from komi_private.shop_cosmetic_trades where sender=actor and status='pending' and expires_at>now())>=10
   then raise exception 'Too many open trades' using errcode='22023'; end if;
   insert into komi_private.shop_cosmetic_trades(sender,recipient,offered,wanted)
     values(actor,partner,p_offered,p_wanted) returning * into offer;
   return jsonb_build_object('id',offer.id,'status',offer.status);
 end if;

 if (select count(*) from komi_private.shop_item_prices where tradeable and item_id in (offer.offered,offer.wanted))<>2
 or not exists(select 1 from komi_private.premium_store_purchases where user_id=offer.sender and item_id=offer.offered)
 or not exists(select 1 from komi_private.premium_store_purchases where user_id=offer.recipient and item_id=offer.wanted)
 or exists(select 1 from komi_private.premium_store_purchases
   where (user_id=offer.sender and item_id=offer.wanted) or (user_id=offer.recipient and item_id=offer.offered))
 then raise exception 'Trade inventory changed' using errcode='22023'; end if;

 update public.komi_premium_cosmetic_equips
   set frame_id=case when frame_id=offer.offered then null else frame_id end,
       plate_id=case when plate_id=offer.offered then null else plate_id end,updated_at=now()
   where user_id=offer.sender and (frame_id=offer.offered or plate_id=offer.offered);
 update public.komi_premium_cosmetic_equips
   set frame_id=case when frame_id=offer.wanted then null else frame_id end,
       plate_id=case when plate_id=offer.wanted then null else plate_id end,updated_at=now()
   where user_id=offer.recipient and (frame_id=offer.wanted or plate_id=offer.wanted);
 update komi_private.premium_store_purchases p
   set user_id=case when p.user_id=offer.sender then offer.recipient else offer.sender end
   where (p.user_id=offer.sender and p.item_id=offer.offered) or (p.user_id=offer.recipient and p.item_id=offer.wanted);
 update komi_private.shop_cosmetic_trades set status='accepted' where id=offer.id;
 return jsonb_build_object('id',offer.id,'status','accepted');
end $$;
revoke all on function komi_shop_wave_private.shop_cosmetic_trade(text,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function komi_shop_wave_private.shop_cosmetic_trade(text,uuid,uuid,text,text) to authenticated;

create function public.komi_shop_cosmetic_trade(p_action text,p_trade uuid default null,p_friend uuid default null,
 p_offered text default null,p_wanted text default null)
returns jsonb language sql security invoker set search_path=''
as $$ select komi_shop_wave_private.shop_cosmetic_trade(p_action,p_trade,p_friend,p_offered,p_wanted) $$;
revoke all on function public.komi_shop_cosmetic_trade(text,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.komi_shop_cosmetic_trade(text,uuid,uuid,text,text) to authenticated;

create function public.komi_shop_amimagazin_revision()
returns text language sql immutable security invoker set search_path=''
as $$ select '20261129-amimagazin'::text $$;
revoke all on function public.komi_shop_amimagazin_revision() from public,anon,authenticated;
grant execute on function public.komi_shop_amimagazin_revision() to anon,authenticated;
commit;
