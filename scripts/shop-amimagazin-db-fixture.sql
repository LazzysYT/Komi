\set ON_ERROR_STOP on
-- Run after animated-shop-db-fixture.sql on the same disposable database.
alter table public.komi_premium_cosmetic_equips
 add constraint komi_premium_cosmetic_equips_overlay_id_check check(overlay_id is null or overlay_id='overlay_rain'),
 add constraint komi_premium_cosmetic_equips_showcase_id_check check(showcase_id is null or showcase_id='showcase_film'),
 add constraint komi_premium_cosmetic_equips_icon_id_check check(icon_id is null or icon_id='icon_ramen'),
 add constraint komi_premium_cosmetic_equips_plate_id_check check(plate_id is null or plate_id='plate_speech'),
 add constraint komi_premium_cosmetic_equips_mascot_id_check check(mascot_id is null or mascot_id='mascot_cat');
create table public.komi_friendships (user_a uuid not null references auth.users(id),user_b uuid not null references auth.users(id),primary key(user_a,user_b));
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000011'),
 ('00000000-0000-0000-0000-000000000012'),('00000000-0000-0000-0000-000000000013');
insert into public.komi_friendships values ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012');
insert into public.komi_anicoin_wallets values ('00000000-0000-0000-0000-000000000011',200),
 ('00000000-0000-0000-0000-000000000012',200),('00000000-0000-0000-0000-000000000013',200);
\ir ../supabase/migrations/20261129183323_amimagazin_cosmetics.sql
set role anon;
do $$ begin
 if public.komi_shop_amimagazin_revision()<>'20261129-amimagazin' then raise exception 'Incorrect revision'; end if;
 begin perform public.komi_shop_cosmetic_trade('read');raise exception 'Anonymous read allowed';exception when insufficient_privilege then null;end;
 begin perform public.komi_shop_frame_design(null);raise exception 'Anonymous design change allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$ declare r jsonb; begin
 r:=public.komi_shop_cart_buy_equip(array['frame_saw','mascot_pochita','name_red_strokes','overlay_industrial']);
 if (r->>'spent')::int<>65 or r->>'frame_id'<>'frame_saw' or r->>'mascot_id'<>'mascot_pochita'
 then raise exception 'Incorrect Chainsaw bundle %',r; end if;
 perform public.komi_shop_frame_design('{"rim":"porcelain","detail":"wings","particles":"stars"}');
 if not exists(select 1 from public.komi_premium_cosmetic_equips where user_id=auth.uid() and frame_id is null and frame_design->>'rim'='porcelain')
 then raise exception 'Custom frame not saved'; end if;
 begin perform public.komi_shop_frame_design('{"rim":"silk","detail":"invalid","particles":"none"}');raise exception 'Invalid design saved';exception when check_violation then null;end;
 perform public.komi_premium_store('buy_equip','frame_torii');
 if not exists(select 1 from public.komi_premium_cosmetic_equips where user_id=auth.uid() and frame_id='frame_torii' and frame_design is null)
 then raise exception 'Equipping a frame did not clear the design'; end if;
 begin perform public.komi_shop_cosmetic_trade('send',p_friend=>'00000000-0000-0000-0000-000000000013',p_offered=>'frame_torii',p_wanted=>'plate_manga_bubble');
 raise exception 'Sent to a non-friend';exception when insufficient_privilege then null;end;
 begin perform public.komi_shop_cosmetic_trade('send',p_friend=>'00000000-0000-0000-0000-000000000012',p_offered=>'frame_saw',p_wanted=>'plate_manga_bubble');
 raise exception 'Bundle part was tradeable';exception when invalid_parameter_value then null;end;
 r:=public.komi_shop_cosmetic_trade('send',p_friend=>'00000000-0000-0000-0000-000000000012',p_offered=>'frame_torii',p_wanted=>'plate_manga_bubble');
 perform set_config('fixture.trade_id',r->>'id',false);
 if (public.komi_shop_cosmetic_trade('send',p_friend=>'00000000-0000-0000-0000-000000000012',p_offered=>'frame_torii',p_wanted=>'plate_manga_bubble')->>'id')<>(r->>'id')
 then raise exception 'Duplicate outstanding offer';end if;
 begin perform public.komi_shop_cosmetic_trade('accept',(r->>'id')::uuid);
 raise exception 'Sender accepted own offer';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000013',false);
do $$ begin
 if jsonb_array_length(public.komi_shop_cosmetic_trade('read'))<>0 then raise exception 'Non-party read allowed';end if;
 begin perform public.komi_shop_cosmetic_trade('accept',current_setting('fixture.trade_id')::uuid);
 raise exception 'Non-party accepted offer';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000012',false);
do $$ declare id uuid:=current_setting('fixture.trade_id')::uuid; r jsonb; begin
 if jsonb_array_length(public.komi_shop_cosmetic_trade('read'))<>1 then raise exception 'Incoming offer is missing';end if;
 begin perform public.komi_shop_cosmetic_trade('accept',id);
 raise exception 'Trade without the wanted item succeeded';exception when invalid_parameter_value then null;end;
 perform public.komi_premium_store('buy_equip','plate_manga_bubble');
 perform public.komi_shop_cosmetic_trade('accept',id);
 perform public.komi_shop_cosmetic_trade('accept',id);
 r:=public.komi_premium_store('read',null);
 if (r->>'balance')::int<>190 or not (r->'owned' ? 'frame_torii') or r->'owned' ? 'plate_manga_bubble' or r->>'plate_id' is not null
 then raise exception 'Recipient balance, ownership or equip mismatch %',r; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$ declare r jsonb:=public.komi_premium_store('read',null); begin
 if (r->>'balance')::int<>110 or not (r->'owned' ? 'plate_manga_bubble') or r->'owned' ? 'frame_torii' or r->>'frame_id' is not null
 then raise exception 'Sender balance, ownership or equip mismatch %',r; end if;
end $$;
reset role;
select 'PASS: bundle pricing, design validation, friend consent, trade isolation, idempotent transfer and zero AniCoin trade cost' as result;
