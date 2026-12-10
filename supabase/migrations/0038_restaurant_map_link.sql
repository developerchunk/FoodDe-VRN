-- =============================================================================
-- 0038 — A restaurant's Google Maps link, instead of its coordinates
--
-- The stored coordinates put some restaurants in the wrong place on the map.
-- The admin now pastes the restaurant's own Google Maps link (the Share link
-- from Google Maps), and that is what "View on map" opens. A restaurant with
-- no link shows no map button; the coordinates are never used for it.
--
-- The coordinates go back to being private (they are only for riders), so
-- get_kitchens() returns map_url in their place -- dropped and created again,
-- since its return type changes.
-- =============================================================================

begin;

alter table public.kitchens add column if not exists map_url text;

-- Only a Google Maps address over https: this is a link guests tap.
alter table public.kitchens drop constraint if exists kitchens_map_url_google;
alter table public.kitchens add constraint kitchens_map_url_google check (
  map_url is null
  or map_url ~* '^https://(maps\.app\.goo\.gl|goo\.gl/maps|(www\.)?google\.[a-z.]+/maps|maps\.google\.[a-z.]+)(/|\?|$)'
);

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
  map_url      text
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
         k.map_url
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

-- The profile carries nothing private -- the coordinates included again.
do $$
begin
  if exists (select 1
               from information_schema.routines r
               join information_schema.parameters p
                 on p.specific_name = r.specific_name
              where r.routine_schema = 'public'
                and r.routine_name = 'get_kitchens'
                and p.parameter_mode = 'OUT'
                and p.parameter_name in ('whatsapp_number', 'owner_name', 'gst_number',
                                         'latitude', 'longitude')) then
    raise exception 'get_kitchens exposes a private kitchen column';
  end if;
end $$;

commit;
