begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create function komi_perks_private.stop_cursor_orders()
returns trigger language plpgsql set search_path=''
as $$
begin
 if left(new.item_id,7)='cursor_' then
   raise exception 'Custom cursors are retired' using errcode='22023';
 end if;
 return new;
end;
$$;
revoke all on function komi_perks_private.stop_cursor_orders() from public,anon,authenticated;
create trigger komi_stop_cursor_orders before insert on komi_profile_extras_private.purchases
for each row execute function komi_perks_private.stop_cursor_orders();

create function komi_perks_private.clear_cursor_equip()
returns trigger language plpgsql set search_path=''
as $$
begin
 new.cursor_id:=null;
 return new;
end;
$$;
revoke all on function komi_perks_private.clear_cursor_equip() from public,anon,authenticated;
create trigger komi_clear_cursor_equip before insert or update on komi_profile_extras_private.appearance
for each row execute function komi_perks_private.clear_cursor_equip();
update komi_profile_extras_private.appearance set cursor_id=null where cursor_id is not null;

create view komi_perks_private.cinema_films as
select a.shikimori_id as id,left(a.data->>'title',200) as title,
       a.data->>'poster' as poster,
       case when a.data->>'year' ~ '^[12][0-9]{3}$' then (a.data->>'year')::int end as year,
       case when jsonb_typeof(a.data->'genres')='array' then a.data->'genres'
            else jsonb_build_array(a.data->>'genre') end as genres
from public.anime_catalog a
where a.sync_status='synced' and lower(a.data->>'type') in ('movie','фильм')
  and nullif(btrim(a.data->>'title'),'') is not null
  and case when jsonb_typeof(a.data->'episodes')='array' then jsonb_array_length(a.data->'episodes')=1 else false end;
revoke all on komi_perks_private.cinema_films from public,anon,authenticated;

create table komi_perks_private.viewer_programs (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 label text not null check(char_length(label) between 3 and 64),
 intro text not null check(char_length(intro) between 1 and 280),
 film_ids bigint[] not null check(cardinality(film_ids) between 2 and 6),
 created_at timestamptz not null default now()
);
create index komi_viewer_programs_owner on komi_perks_private.viewer_programs(owner_id,created_at desc);
alter table komi_perks_private.viewer_programs enable row level security;
revoke all on komi_perks_private.viewer_programs from public,anon,authenticated;

create function komi_perks_private.program_card(p komi_perks_private.viewer_programs)
returns jsonb language sql stable set search_path=''
as $$
 select jsonb_build_object('id',p.id,'label',p.label,'intro',p.intro,
   'author',left(coalesce(pr.display_name,pr.username,'Зритель Komi'),50),
   'films',(select jsonb_agg(jsonb_build_object('id',film.id,'title',coalesce(c.title,'Фильм недоступен'),
      'poster',c.poster,'year',c.year,'available',c.id is not null) order by film.seq)
     from unnest(p.film_ids) with ordinality film(id,seq)
     left join komi_perks_private.cinema_films c on c.id=film.id))
 from (values (1)) anchor(n)
 left join public.komi_profiles pr on pr.user_id=p.owner_id
$$;
revoke all on function komi_perks_private.program_card(komi_perks_private.viewer_programs) from public,anon,authenticated;

create function komi_perks_private.viewer_program(p_action text,p_id uuid,p_label text,p_intro text,p_films bigint[],p_query text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=komi_perks_private.verified_actor();
 new_label text:=btrim(p_label); new_intro text:=btrim(p_intro); search text:=btrim(p_query);
 saved komi_perks_private.viewer_programs;
begin
 if p_action='share' then
   return (select komi_perks_private.program_card(p) from komi_perks_private.viewer_programs p
     join auth.users u on u.id=p.owner_id and u.deleted_at is null where p.id=p_id);
 end if;
 if actor is null then raise exception 'Verified account required' using errcode='42501'; end if;
 if p_action='search' then
   if search is null or length(search) not between 2 and 80 then return '[]'::jsonb; end if;
   return coalesce((select jsonb_agg(to_jsonb(f) order by lower(f.title),f.id) from
     (select c.id,c.title,c.poster,c.year from komi_perks_private.cinema_films c
      where strpos(lower(c.title),lower(search))>0 order by lower(c.title),c.id limit 12) f),'[]'::jsonb);
 elsif p_action='mine' then
   return coalesce((select jsonb_agg(komi_perks_private.program_card(p) order by p.created_at desc,p.id)
     from komi_perks_private.viewer_programs p where p.owner_id=actor),'[]'::jsonb);
 elsif p_action='remove' then
   delete from komi_perks_private.viewer_programs where id=p_id and owner_id=actor;
   return jsonb_build_object('removed',found);
 elsif p_action is distinct from 'save' then
   raise exception 'Invalid program action' using errcode='22023';
 end if;
 if new_label is null or length(new_label) not between 3 and 64 or new_intro is null or length(new_intro) not between 1 and 280
    or p_films is null or cardinality(p_films) not between 2 and 6
    or (select count(distinct c.id) from komi_perks_private.cinema_films c where c.id=any(p_films))<>cardinality(p_films)
 then raise exception 'Invalid film program' using errcode='22023'; end if;
 if p_id is not null then
   update komi_perks_private.viewer_programs set label=new_label,intro=new_intro,film_ids=p_films
     where id=p_id and owner_id=actor returning * into saved;
   if not found then raise exception 'Program unavailable' using errcode='42501'; end if;
 else
   perform pg_advisory_xact_lock(hashtextextended('komi:program:'||actor::text,0));
   if (select count(*) from komi_perks_private.viewer_programs where owner_id=actor)>=12
   then raise exception 'Program limit' using errcode='22023'; end if;
   insert into komi_perks_private.viewer_programs(owner_id,label,intro,film_ids)
     values(actor,new_label,new_intro,p_films) returning * into saved;
 end if;
 return komi_perks_private.program_card(saved);
end;
$$;
revoke all on function komi_perks_private.viewer_program(text,uuid,text,text,bigint[],text) from public,anon,authenticated;
grant execute on function komi_perks_private.viewer_program(text,uuid,text,text,bigint[],text) to anon,authenticated;
create function public.komi_viewer_program(p_action text,p_id uuid default null,p_label text default null,p_intro text default null,
 p_films bigint[] default null,p_query text default null)
returns jsonb language sql security invoker set search_path=''
as $$ select komi_perks_private.viewer_program(p_action,p_id,p_label,p_intro,p_films,p_query) $$;
revoke all on function public.komi_viewer_program(text,uuid,text,text,bigint[],text) from public,anon,authenticated;
grant execute on function public.komi_viewer_program(text,uuid,text,text,bigint[],text) to anon,authenticated;

create table komi_perks_private.trade_offers (
 user_id uuid not null references auth.users(id) on delete cascade,
 item_id text not null references komi_private.shop_item_prices(item_id),
 primary key(user_id,item_id)
);
alter table komi_perks_private.trade_offers enable row level security;
revoke all on komi_perks_private.trade_offers from public,anon,authenticated;

create function komi_perks_private.trade_suggestions(p_item text,p_offer boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=komi_perks_private.verified_actor();
begin
 if actor is null then raise exception 'Verified account required' using errcode='42501'; end if;
 if (p_item is null)<>(p_offer is null) then raise exception 'Invalid trade preference' using errcode='22023'; end if;
 if p_offer then
   if not exists(select 1 from komi_private.premium_store_purchases b
      join komi_private.shop_item_prices p using(item_id) where b.user_id=actor and b.item_id=p_item
      and p.tradeable and left(b.item_id,6)='frame_')
   then raise exception 'Tradable frame required' using errcode='22023'; end if;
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
revoke all on function komi_perks_private.trade_suggestions(text,boolean) from public,anon,authenticated;
grant execute on function komi_perks_private.trade_suggestions(text,boolean) to authenticated;
create function public.komi_trade_suggestions(p_item text default null,p_offer boolean default null)
returns jsonb language sql security invoker set search_path=''
as $$ select komi_perks_private.trade_suggestions(p_item,p_offer) $$;
revoke all on function public.komi_trade_suggestions(text,boolean) from public,anon,authenticated;
grant execute on function public.komi_trade_suggestions(text,boolean) to authenticated;

create table komi_perks_private.gift_postcards (
 gift_id bigint primary key references komi_private.shop_gifts(id) on delete cascade,
 style text not null check(style in ('lantern','stars','film'))
);
alter table komi_perks_private.gift_postcards enable row level security;
revoke all on komi_perks_private.gift_postcards from public,anon,authenticated;
create function komi_perks_private.postcard_gifts(p_action text,p_item text,p_recipient uuid,p_message text,p_style text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=komi_perks_private.verified_actor(); response jsonb; new_id bigint;
begin
 if actor is null then raise exception 'Verified account required' using errcode='42501'; end if;
 if p_action='send' and p_style is not null and p_style not in ('lantern','stars','film')
 then raise exception 'Unknown postcard style' using errcode='22023'; end if;
 response:=public.komi_shop_gifts(p_action,p_item,p_recipient,p_message);
 if p_action='send' and p_style is not null then
   -- The underlying send holds the sender wallet lock for the rest of this transaction.
   select g.id into strict new_id from komi_private.shop_gifts g
      where g.sender_id=actor and g.recipient_id=p_recipient and g.item_id=p_item order by g.id desc limit 1;
   insert into komi_perks_private.gift_postcards values(new_id,p_style);
 end if;
 return jsonb_set(response,'{received}',coalesce((
   select jsonb_agg(case when p.style is null then entry else entry||jsonb_build_object('postcard',p.style) end order by seq)
   from jsonb_array_elements(response->'received') with ordinality r(entry,seq)
   left join komi_perks_private.gift_postcards p on p.gift_id=(entry->>'id')::bigint
 ),'[]'::jsonb));
end;
$$;
revoke all on function komi_perks_private.postcard_gifts(text,text,uuid,text,text) from public,anon,authenticated;
grant execute on function komi_perks_private.postcard_gifts(text,text,uuid,text,text) to authenticated;
create function public.komi_postcard_gifts(p_action text default 'read',p_item text default null,p_recipient uuid default null,
 p_message text default '',p_style text default null)
returns jsonb language sql security invoker set search_path=''
as $$ select komi_perks_private.postcard_gifts(p_action,p_item,p_recipient,p_message,p_style) $$;
revoke all on function public.komi_postcard_gifts(text,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.komi_postcard_gifts(text,text,uuid,text,text) to authenticated;

create table komi_perks_private.film_impressions (
 user_id uuid not null references auth.users(id) on delete cascade,
 anime_id bigint not null,
 note text not null check(char_length(note) between 1 and 500),
 primary key(user_id,anime_id)
);
alter table komi_perks_private.film_impressions enable row level security;
revoke all on komi_perks_private.film_impressions from public,anon,authenticated;

create function komi_perks_private.after_film(p_anime bigint,p_action text,p_note text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=komi_perks_private.verified_actor();
 watched komi_perks_private.cinema_films; impression text;
begin
 if actor is null then raise exception 'Verified account required' using errcode='42501'; end if;
 if p_action not in ('read','save','remove') or p_action is null
 then raise exception 'Invalid film action' using errcode='22023'; end if;
 if p_action='remove' then
   delete from komi_perks_private.film_impressions where user_id=actor and anime_id=p_anime;
 end if;
 select * into watched from komi_perks_private.cinema_films where id=p_anime;
 if not found or not exists(select 1 from public.komi_watched_episodes
    where user_id=actor and anime_id=p_anime and season=1 and episode_index=0) then
   if p_action='save' then raise exception 'Mark film watched first' using errcode='22023'; end if;
   return null;
 end if;
 if p_action='save' then
   if p_note is null or length(btrim(p_note)) not between 1 and 500
   then raise exception 'Invalid film impression' using errcode='22023'; end if;
   insert into komi_perks_private.film_impressions(user_id,anime_id,note) values(actor,p_anime,btrim(p_note))
     on conflict(user_id,anime_id) do update set note=excluded.note;
 end if;
 select note into impression from komi_perks_private.film_impressions where user_id=actor and anime_id=p_anime;
 return jsonb_build_object('note',impression,'recommendations',coalesce((
   select jsonb_agg(to_jsonb(r)-'shared_count'-'year_distance'-'is_watched'
       order by r.shared_count desc,r.is_watched,r.year_distance nulls last,r.id)
   from (
     select c.id,c.title,c.poster,c.year,shared.count as shared_count,
       abs(c.year-watched.year) as year_distance,
       exists(select 1 from public.komi_watched_episodes w where w.user_id=actor and w.anime_id=c.id) as is_watched,
       case when shared.count>0 then 'Общие жанры: '||shared.labels
         when c.year=watched.year then 'Фильмы вышли в одном году · '||c.year::text
         when c.year is not null and watched.year is not null and abs(c.year-watched.year)<=5
           then 'Близкие годы выхода · '||watched.year::text||' и '||c.year::text
         else 'Полнометражный или короткий аниме-фильм на один сеанс'
       end as reason
     from komi_perks_private.cinema_films c
     cross join lateral (
       select count(*) as count,string_agg(label,', ' order by label) as labels from (
         select distinct left(g,45) as label from jsonb_array_elements_text(watched.genres) a(g)
         where g is not null and lower(btrim(g)) not in ('','аниме','animation','anime')
           and exists(select 1 from jsonb_array_elements_text(c.genres) b(h) where lower(btrim(h))=lower(btrim(g)))
       ) common
     ) shared
     where c.id<>p_anime
     order by shared.count desc,is_watched,year_distance nulls last,c.id limit 3
   ) r
 ),'[]'::jsonb));
end;
$$;
revoke all on function komi_perks_private.after_film(bigint,text,text) from public,anon,authenticated;
grant execute on function komi_perks_private.after_film(bigint,text,text) to authenticated;
create function public.komi_after_film(p_anime bigint,p_action text default 'read',p_note text default null)
returns jsonb language sql security invoker set search_path=''
as $$ select komi_perks_private.after_film(p_anime,p_action,p_note) $$;
revoke all on function public.komi_after_film(bigint,text,text) from public,anon,authenticated;
grant execute on function public.komi_after_film(bigint,text,text) to authenticated;

commit;
