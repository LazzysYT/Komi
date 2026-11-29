\set ON_ERROR_STOP on
-- Run after shop-perks-db-fixture.sql and the production gift RPC in the disposable database.
alter table public.komi_profiles add column if not exists display_name text;
create table komi_profile_extras_private.appearance(user_id uuid primary key,cursor_id text,effect_id text);
insert into komi_profile_extras_private.purchases(user_id,item_id,price) values
 ('00000000-0000-0000-0000-000000000011','cursor_katana',10);
insert into komi_profile_extras_private.appearance values
 ('00000000-0000-0000-0000-000000000011','cursor_katana',null);
update public.anime_catalog set data=data||jsonb_build_object('type','movie','year',2010+shikimori_id%8,
 'genres',jsonb_build_array(case when shikimori_id=10408 then 'Драма' else 'Романтика' end,'Драма'));
update public.komi_anicoin_wallets set balance=200 where user_id='00000000-0000-0000-0000-000000000011';
\ir ../supabase/migrations/20261129201338_komi_community_cinema.sql
\ir ../supabase/migrations/20261129201746_komi_trade_comment_styles.sql

do $$
declare a uuid:='00000000-0000-0000-0000-000000000011';
begin
 begin insert into komi_profile_extras_private.purchases(user_id,item_id,price) values(a,'cursor_star',25);
  raise exception 'Retired cursor bought';exception when invalid_parameter_value then null;end;
 update komi_profile_extras_private.appearance set cursor_id='cursor_katana',effect_id='friend_fx_stars' where user_id=a;
 if exists(select 1 from komi_profile_extras_private.appearance where cursor_id is not null or effect_id is distinct from 'friend_fx_stars')
 or not exists(select 1 from komi_profile_extras_private.purchases where user_id=a and item_id='cursor_katana')
 then raise exception 'Retired cursor or unrelated data changed';end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$
declare p jsonb; gift jsonb; first_balance integer;
begin
 if jsonb_array_length(public.komi_viewer_program('search',p_query=>'Film'))<>6 then raise exception 'Film filter failed';end if;
 p:=public.komi_viewer_program('save',p_label=>'Киновечер',p_intro=>'Два фильма',p_films=>array[10408,16782]::bigint[]);
 if p->'films'->0->>'id'<>'10408' then raise exception 'Order wrong'; end if;
 perform set_config('fixture.program_id',p->>'id',false);
 p:=public.komi_viewer_program('save',p_id=>(p->>'id')::uuid,p_label=>'Вечер кино',p_intro=>'Программа',p_films=>array[16782,10408]::bigint[]);
 if p->'films'->0->>'id'<>'16782' then raise exception 'Edit order wrong'; end if;
 begin perform public.komi_viewer_program('save',p_label=>'Ошибочный',p_intro=>'Повтор',p_films=>array[10408,10408]::bigint[]);
   raise exception 'Duplicate film accepted';exception when invalid_parameter_value then null;end;
 perform public.komi_premium_store('buy_equip','frame_origami');
 perform public.komi_trade_suggestions('frame_origami',true);
 perform public.komi_trade_suggestions('plate_manga_bubble',true);
 perform public.komi_shop_wishlist('save',p_item=>'frame_torii',p_wanted=>true);
 if jsonb_array_length(public.komi_trade_suggestions()->'matches')<>0 then raise exception 'Unilateral match';end if;
 first_balance:=(public.komi_premium_store('read',null)->>'balance')::integer;
 begin perform public.komi_postcard_gifts('send','frame_kintsugi','00000000-0000-0000-0000-000000000012','Привет','unknown');
   raise exception 'Unknown postcard accepted';exception when invalid_parameter_value then null;end;
 gift:=public.komi_postcard_gifts('send','frame_kintsugi','00000000-0000-0000-0000-000000000012','Привет','stars');
 if (gift->>'balance')::int<>first_balance-30 then raise exception 'Gift charged incorrect amount';end if;
 begin perform public.komi_postcard_gifts('send','frame_kintsugi','00000000-0000-0000-0000-000000000012','Повтор','film');
   raise exception 'Duplicate charge';exception when invalid_parameter_value then null;end;
 if (public.komi_premium_store('read',null)->>'balance')::int<>first_balance-30 then raise exception 'Failed gift charged';end if;
 insert into public.komi_watched_episodes(user_id,anime_id,season,episode_index)
 values(auth.uid(),10408,1,0) on conflict do nothing;
 p:=public.komi_after_film(10408,'save','Личная запись');
 if p->>'note'<>'Личная запись' or jsonb_array_length(p->'recommendations')<>3 or p->'recommendations'->0->>'reason' not like 'Общие жанры%'
 then raise exception 'Film note or reasons failed %',p;end if;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000012',false);
do $$
declare r jsonb; id uuid:=current_setting('fixture.program_id')::uuid;
begin
 if jsonb_array_length(public.komi_viewer_program('mine'))<>0 or (public.komi_viewer_program('remove',id)->>'removed')::boolean
 then raise exception 'Cross-owner route access';end if;
 begin perform public.komi_viewer_program('save',id,'Чужой фильм','Текст',array[10408,14349]::bigint[]);
   raise exception 'Cross-owner edit succeeded';exception when insufficient_privilege then null;end;
 perform public.komi_shop_wishlist('save',p_item=>'frame_origami',p_wanted=>true);
 perform public.komi_shop_wishlist('save',p_item=>'plate_manga_bubble',p_wanted=>true);
 r:=public.komi_trade_suggestions('frame_torii',true);
 if r->'matches'->0->>'wanted' is distinct from 'frame_origami' or r->'matches'->0->>'offered' is distinct from 'frame_torii'
 then raise exception 'Reciprocal match missing %',r;end if;
 if not exists(select 1 from jsonb_array_elements(r->'matches') m where m->>'wanted'='plate_manga_bubble')
 then raise exception 'Tradable comment style could not be matched';end if;
 if not exists(select 1 from jsonb_array_elements(public.komi_postcard_gifts()->'received') g
     where g->>'item'='frame_kintsugi' and g->>'postcard'='stars' and g->>'note'='Привет')
 then raise exception 'Recipient cannot open postcard';end if;
 if public.komi_after_film(10408) is not null then raise exception 'Other profile film access';end if;
 begin perform public.komi_after_film(10408,'save','Чужая запись');
   raise exception 'Started an unwatched film note';exception when invalid_parameter_value then null;end;
 insert into public.komi_watched_episodes(user_id,anime_id,season,episode_index) values(auth.uid(),10408,1,0);
 if public.komi_after_film(10408)->>'note' is not null then raise exception 'Read another user note';end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000013',false);
do $$ begin
 if jsonb_array_length(public.komi_trade_suggestions()->'matches')<>0 or jsonb_array_length(public.komi_postcard_gifts()->'received')<>0
 then raise exception 'Non-party saw trade or gift';end if;
end $$;
reset role;
set role anon;
select set_config('request.jwt.claim.sub','',false);
do $$
declare id uuid:=current_setting('fixture.program_id')::uuid;
begin
 if public.komi_viewer_program('share',id)->>'label' is distinct from 'Вечер кино'
 then raise exception 'Guest program link failed';end if;
 begin perform public.komi_viewer_program('mine');raise exception 'Guest could list programs';exception when insufficient_privilege then null;end;
 begin perform public.komi_after_film(10408);raise exception 'Guest could read impressions';exception when insufficient_privilege then null;end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$
declare id uuid:=current_setting('fixture.program_id')::uuid;
begin
 if not (public.komi_viewer_program('remove',id)->>'removed')::boolean or public.komi_viewer_program('share',id) is not null
 then raise exception 'Program link survived removal';end if;
 perform public.komi_trade_suggestions('plate_manga_bubble',false);
 if jsonb_array_length(public.komi_trade_suggestions('frame_origami',false)->'matches')<>0
 then raise exception 'Opt-out did not invalidate match';end if;
 if public.komi_after_film(10408,'remove')->>'note' is not null then raise exception 'Note survived removal';end if;
end $$;
reset role;
select 'PASS: cursor retirement, share links, reciprocal exchanges, gift animation metadata and private film notes' as result;
