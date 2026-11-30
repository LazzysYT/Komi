-- Add new products to the existing private price registry and equip slots.
-- The established single-item/cart RPCs still own balance and ownership.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create temporary table profile_edition_prices (item_id text primary key, cost integer not null) on commit drop;
insert into pg_temp.profile_edition_prices values
 ('name_sunset_credits',15),
 ('name_aurora_ink',20),
 ('name_blueprint',10),
 ('name_sakura_letter',15),
 ('plate_editor_note',10),
 ('plate_train_window',20),
 ('plate_projection_booth',25),
 ('xp_projection_film',15),
 ('xp_star_chart',25),
 ('xp_rainfall_meter',20),
 ('showcase_manga_triptych',25),
 ('showcase_neon_marquee',35),
 ('showcase_library_shelf',30),
 ('card_lantern_window',20),
 ('card_manga_print',25),
 ('card_city_cassette',30),
 ('commentfx_sparkle',15),
 ('commentfx_twist',20);

do $extend$
declare slot record; prior text; validated boolean; ids text[];
begin
 for slot in
   select 'komi_private.premium_store_purchases'::regclass as relation,
          'premium_store_purchases_item_id_check' as constraint_name,'item_id' as field,null::text as kind
   union all
   select 'public.komi_premium_cosmetic_equips'::regclass,
          'komi_premium_cosmetic_equips_'||item_kind||'_id_check', item_kind||'_id', item_kind
   from (select distinct split_part(item_id,'_',1) as item_kind from pg_temp.profile_edition_prices) categories
   union all
   select 'public.komi_comment_animated_reactions'::regclass,
          'komi_comment_animated_reactions_effect_id_check','effect_id','commentfx'
 loop
   execute format('lock table %s in access exclusive mode',slot.relation);
   select pg_get_expr(conbin,conrelid),convalidated into prior,validated
   from pg_constraint where conrelid=slot.relation and conname=slot.constraint_name and contype='c';
   if prior is null or validated is not true then
     raise exception 'Missing or invalid cosmetic constraint: %',slot.constraint_name;
   end if;
   select array_agg(item_id order by item_id) into ids from pg_temp.profile_edition_prices
     where slot.kind is null or slot.kind=split_part(item_id,'_',1);
   execute format('alter table %s drop constraint %I, add constraint %I check ((%s) or %I = any (%L::text[]))',
     slot.relation,slot.constraint_name,slot.constraint_name,prior,slot.field,ids);
 end loop;
end;
$extend$;

insert into komi_private.shop_item_prices(item_id,cost,giftable,tradeable)
select item_id,cost,false,false from pg_temp.profile_edition_prices on conflict(item_id) do nothing;
do $verify$
begin
 if exists(select 1 from pg_temp.profile_edition_prices expected
   left join komi_private.shop_item_prices actual using(item_id)
   where actual.cost is distinct from expected.cost or actual.giftable is distinct from false
     or actual.tradeable is distinct from false) then
   raise exception 'Profile edition AniCoin price or eligibility mismatch';
 end if;
end;
$verify$;

create function public.komi_shop_profile_editions_revision()
returns text language sql immutable security invoker set search_path='' as $$
 select '20261130-profile-editions'::text
$$;
revoke all on function public.komi_shop_profile_editions_revision() from public,anon,authenticated;
grant execute on function public.komi_shop_profile_editions_revision() to anon,authenticated;
commit;
