-- =============================================================================
-- 0037 — A restaurant's map pin is public
--
-- Guests can now open a restaurant on the map ("View on map"). The pin is the
-- restaurant's own shop location, so it joins the public profile. Everything
-- else private stays private: WhatsApp number, owner, GST.
--
-- get_kitchens() gains two columns, so it is dropped and created again --
-- exactly 0035's body plus latitude and longitude.
--
-- Also: guests now call kitchens "restaurants", so 0036's refusal says so.
-- =============================================================================

begin;

drop function if exists public.get_kitchens();

create function public.get_kitchens()
returns table (
  id           text,
  name         text,
  tagline      text,
  about        text,
  cuisines     text[],
  cover_url    text,
  is_original  boolean,
  since_year   int,
  highlights   text[],
  area         text,
  address      text,
  opens_at     time,
  closes_at    time,
  is_sunday_off boolean,
  is_open_now  boolean,
  fssai_license text,
  sort_order   int,
  dish_count   int,
  latitude     numeric,
  longitude    numeric
)
language sql
security definer
set search_path = public
stable
as $$
  select k.id, k.place_name, k.tagline, k.about, k.cuisines, k.cover_url,
         k.is_original, k.since_year, k.highlights, k.area, k.address,
         k.opens_at, k.closes_at, k.is_sunday_off,
         public.kitchen_is_open(k.opens_at, k.closes_at, k.is_sunday_off),
         k.fssai_license, k.sort_order,
         (select count(*)::int
            from public.menu_items m
            join public.categories c on c.id = m.category_id
           where m.kitchen_id = k.id and m.is_available and c.is_active),
         k.latitude, k.longitude
    from public.kitchens k
   where k.is_active
     and exists (select 1
                   from public.menu_items m
                   join public.categories c on c.id = m.category_id
                  where m.kitchen_id = k.id and m.is_available and c.is_active)
   order by k.sort_order, k.place_name;
$$;

revoke all on function public.get_kitchens() from public;
grant execute on function public.get_kitchens() to anon, authenticated;

create or replace function public.one_kitchen_per_order()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (select 1 from public.order_tickets t
              where t.order_id = new.order_id
                and t.kitchen_id <> new.kitchen_id) then
    raise exception 'an order can only have dishes from one restaurant'
      using errcode = '22023';
  end if;
  return null;
end $$;

revoke all on function public.one_kitchen_per_order() from public, anon, authenticated;

-- The profile must still carry nothing private.
do $$
begin
  if exists (select 1
               from information_schema.routines r
               join information_schema.parameters p
                 on p.specific_name = r.specific_name
              where r.routine_schema = 'public'
                and r.routine_name = 'get_kitchens'
                and p.parameter_mode = 'OUT'
                and p.parameter_name in ('whatsapp_number', 'owner_name', 'gst_number')) then
    raise exception 'get_kitchens exposes a private kitchen column';
  end if;
end $$;

commit;
