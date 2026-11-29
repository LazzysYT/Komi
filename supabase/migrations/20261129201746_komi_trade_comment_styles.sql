begin;
set local lock_timeout='5s';

create or replace function komi_perks_private.wishlist(p_action text,p_target uuid,p_item text,p_wanted boolean)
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
       or exists(select 1 from komi_private.shop_item_prices where item_id=p_item
         and (split_part(item_id,'_',1)='frame' or tradeable))) then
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

create or replace function komi_perks_private.trade_suggestions(p_item text,p_offer boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=komi_perks_private.verified_actor();
begin
 if actor is null then raise exception 'Verified account required' using errcode='42501'; end if;
 if (p_item is null)<>(p_offer is null) then raise exception 'Invalid trade preference' using errcode='22023'; end if;
 if p_offer then
   if not exists(select 1 from komi_private.premium_store_purchases b
      join komi_private.shop_item_prices p using(item_id) where b.user_id=actor and b.item_id=p_item
      and p.tradeable)
   then raise exception 'Tradable cosmetic required' using errcode='22023'; end if;
   insert into komi_perks_private.trade_offers values(actor,p_item) on conflict do nothing;
 elsif p_offer=false then
   delete from komi_perks_private.trade_offers where user_id=actor and item_id=p_item;
 end if;
 return jsonb_build_object(
   'offered',coalesce((select jsonb_agg(o.item_id order by o.item_id)
     from komi_perks_private.trade_offers o
     join komi_private.premium_store_purchases b using(user_id,item_id)
     join komi_private.shop_item_prices p using(item_id)
     where o.user_id=actor and p.tradeable),'[]'::jsonb),
   'matches',coalesce((select jsonb_agg(to_jsonb(m) order by m.friend,m.offered,m.wanted) from (
     select friend.id as friend,o.item_id as offered,f.item_id as wanted
     from (
       select user_b as id from public.komi_friendships where user_a=actor
       union all select user_a from public.komi_friendships where user_b=actor
     ) friend
     join auth.users u on u.id=friend.id and u.deleted_at is null and u.is_anonymous is not true
     join komi_perks_private.trade_offers f on f.user_id=friend.id
     join komi_private.premium_store_purchases their_owned on their_owned.user_id=f.user_id and their_owned.item_id=f.item_id
     join komi_private.shop_item_prices their_price on their_price.item_id=f.item_id and their_price.tradeable
     join komi_perks_private.wishes mine on mine.user_id=actor and mine.item_id=f.item_id
     join komi_perks_private.wishes theirs on theirs.user_id=f.user_id
     join komi_perks_private.trade_offers o on o.user_id=actor and o.item_id=theirs.item_id
     join komi_private.premium_store_purchases my_owned on my_owned.user_id=actor and my_owned.item_id=o.item_id
     join komi_private.shop_item_prices my_price on my_price.item_id=o.item_id and my_price.tradeable
     where not exists(select 1 from komi_private.premium_store_purchases a where a.user_id=actor and a.item_id=f.item_id)
       and not exists(select 1 from komi_private.premium_store_purchases b where b.user_id=f.user_id and b.item_id=o.item_id)
     order by friend.id,o.item_id,f.item_id limit 30
   ) m),'[]'::jsonb));
end;
$$;

commit;
