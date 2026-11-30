\set ON_ERROR_STOP on
-- Run after animated-shop-db-fixture.sql and shop-amimagazin-db-fixture.sql on the same disposable
-- database. The original fixture does not define these two legacy slot constraints.
alter table public.komi_premium_cosmetic_equips
 add constraint komi_premium_cosmetic_equips_xp_id_check check(xp_id is null or xp_id='xp_story_rhythm'),
 add constraint komi_premium_cosmetic_equips_card_id_check check(card_id is null or card_id='card_graphite');
\ir ../supabase/migrations/20261130211000_komi_shop_profile_editions.sql

set role anon;
do $$ begin
 if public.komi_shop_profile_editions_revision()<>'20261130-profile-editions' then raise exception 'Incorrect revision'; end if;
 begin perform public.komi_premium_store('buy_equip','name_sunset_credits');raise exception 'Anonymous purchase allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000012',false);
do $$ declare r jsonb; before_balance int; begin
 r:=public.komi_premium_store('read',null);
 before_balance:=(r->>'balance')::int;
 begin perform public.komi_premium_store('equip','name_sunset_credits');raise exception 'Unowned style applied';exception when insufficient_privilege then null;end;
 r:=public.komi_shop_cart_buy_equip(array['name_sunset_credits','plate_editor_note','xp_projection_film','showcase_manga_triptych','card_lantern_window','commentfx_sparkle']);
 if (r->>'spent')::int<>100 or (r->>'balance')::int<>before_balance-100
     or r->>'name_id'<>'name_sunset_credits' or r->>'plate_id'<>'plate_editor_note'
     or r->>'xp_id'<>'xp_projection_film' or r->>'showcase_id'<>'showcase_manga_triptych'
     or r->>'card_id'<>'card_lantern_window' or r->>'commentfx_id'<>'commentfx_sparkle'
 then raise exception 'Server prices or equip slots mismatch: %',r; end if;
 r:=public.komi_shop_cart_buy_equip(array['name_sunset_credits','plate_editor_note','xp_projection_film','showcase_manga_triptych','card_lantern_window','commentfx_sparkle']);
 if (r->>'spent')::int<>0 or (r->>'balance')::int<>before_balance-100 then raise exception 'Repeated checkout charged twice: %',r;end if;
 r:=public.komi_premium_store('buy_equip','showcase_neon_marquee');
 if r->>'showcase_id'<>'showcase_neon_marquee' or (r->>'balance')::int<>before_balance-135
 then raise exception 'Single-item purchase failed: %',r;end if;
 r:=public.komi_premium_store('unequip','showcase_neon_marquee');
 if r->>'showcase_id' is not null or (r->>'balance')::int<>before_balance-135 then raise exception 'Unequip altered balance or failed: %',r;end if;
 insert into public.komi_comment_animated_reactions(comment_id,user_id,effect_id) values(1,auth.uid(),'commentfx_sparkle');
 begin update public.komi_comment_animated_reactions set effect_id='commentfx_twist' where comment_id=1 and user_id=auth.uid();
  raise exception 'Unowned reaction applied';exception when insufficient_privilege then null;end;
 r:=public.komi_premium_store('buy_equip','commentfx_twist');
 update public.komi_comment_animated_reactions set effect_id='commentfx_twist' where comment_id=1 and user_id=auth.uid();
 if not exists(select 1 from public.komi_comment_animated_reactions where comment_id=1 and user_id=auth.uid() and effect_id='commentfx_twist')
 then raise exception 'Owned reaction could not replace own existing reaction';end if;
end $$;
reset role;
do $$ begin
 if (select cost from komi_private.shop_item_prices where item_id='frame_torii')<>25
 or (select cost from komi_private.shop_item_prices where item_id='name_mangaka_ink')<>25
 then raise exception 'Legacy pricing changed';end if;
 if exists(select 1 from komi_private.shop_item_prices where item_id in ('card_lantern_window','plate_editor_note') and (giftable or tradeable))
 then raise exception 'Unrequested gift/trade enabled';end if;
end $$;
select 'PASS: profile editions, exact server prices, 6 equip slots, owner-only reactions, no repeat charge' as result;
