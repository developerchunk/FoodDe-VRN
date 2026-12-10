-- =============================================================================
-- 0035 — Kitchens are shown to guests; the super admin schedules what leads
--
-- Until now the guest never learned which kitchen cooked a dish. The product
-- has changed: kitchens are now what a guest browses -- each with a profile,
-- its own menu, and one kitchen per order (enforced in 0036, applied once the
-- new site is live). See docs/REDESIGN.md.
--
-- What stays private: the kitchens table itself (WhatsApp numbers, owner,
-- GST, map pin). Guests read kitchens only through get_kitchens(), which
-- returns the profile and nothing else.
--
-- This migration is additive. get_menu() gains two columns at the end, which
-- the current site ignores, so it can be applied before the new site ships.
-- =============================================================================

begin;

-- --------------------------------------------------------- kitchen profiles
alter table public.kitchens
  add column if not exists tagline     text,
  add column if not exists about       text,
  add column if not exists cuisines    text[] not null default '{}',
  add column if not exists cover_url   text,
  add column if not exists is_original boolean not null default false,
  add column if not exists since_year  int,
  add column if not exists highlights  text[] not null default '{}',
  add column if not exists sort_order  int not null default 0;

alter table public.kitchens drop constraint if exists kitchens_since_year_sane;
alter table public.kitchens add constraint kitchens_since_year_sane
  check (since_year is null or since_year between 1800 and 2100);

-- -------------------------------------------------------------- get_kitchens
-- The public face of a kitchen. Only kitchens that are switched on and have at
-- least one dish on the menu are listed: an empty kitchen page helps nobody.
create or replace function public.get_kitchens()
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
  dish_count   int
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
           where m.kitchen_id = k.id and m.is_available and c.is_active)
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

-- ------------------------------------------------------------------ get_menu
-- Exactly 0030's body, plus the kitchen each dish comes from. The return type
-- changes, so the function is dropped and created again; get_pairings (0026)
-- reads it by column name and is unaffected.
drop function if exists public.get_menu();

create function public.get_menu()
returns table (
  id                text,
  category_id       text,
  category_slug     text,
  category_name     text,
  name              text,
  description       text,
  price_paise       int,
  ingredients       text,
  cooking_time_mins int,
  is_sattvic        boolean,
  is_spicy          boolean,
  is_loved          boolean,
  image_url         text,
  is_available_now  boolean,
  meal_time         text,
  meal_label        text,
  meal_starts_at    time,
  meal_ends_at      time,
  sort_order        int,
  category_sort     int,
  category_image_url text,
  kitchen_id        text,
  kitchen_name      text
)
language sql
security definer
set search_path = public
stable
as $$
  select m.id, m.category_id, c.slug, c.name, m.name, m.description,
         m.price_paise, m.ingredients, m.cooking_time_mins,
         m.is_sattvic, m.is_spicy, m.is_loved, m.image_url,
         public.dish_is_on(m.meal_time,
                           coalesce(m.meal_starts_at, w.starts_at),
                           coalesce(m.meal_ends_at,   w.ends_at),
                           k.opens_at, k.closes_at, k.is_sunday_off),
         m.meal_time, coalesce(w.label, 'All day'),
         coalesce(m.meal_starts_at, w.starts_at),
         coalesce(m.meal_ends_at,   w.ends_at),
         m.sort_order, c.sort_order, c.image_url,
         k.id, k.place_name
    from public.menu_items m
    join public.categories c on c.id = m.category_id
    join public.kitchens   k on k.id = m.kitchen_id
    left join public.meal_windows w on w.slot = m.meal_time
   where c.is_active
     and m.is_available
     and k.is_active
   order by c.sort_order, m.sort_order, m.name;
$$;

revoke all on function public.get_menu() from public;
grant execute on function public.get_menu() to anon, authenticated;

-- ---------------------------------------------------------------- curations
-- What leads the guest's screens, and when. One row is one schedule of one
-- kind; the ids it lists come first, in its order, and everything else
-- follows in the normal order.
--
--   top_picks       menu_items ids  -- the "Top picks" row
--   category_order  categories ids  -- the "What's on your mind?" row and
--                                      the order of sections on a kitchen page
--   kitchen_order   kitchens ids    -- the kitchen list
--
-- When: a daily window [starts_at, ends_at) in IST, which may cross midnight
-- (22:00 - 02:00); both null means all day. `days` limits it to weekdays
-- (0 = Sunday ... 6 = Saturday); null means every day. `valid_from` and
-- `valid_until` (inclusive) bound it by date; null means open-ended.
-- When several are on at once, the highest priority wins, then the newest.
create table if not exists public.curations (
  id          text primary key default public.new_code(),
  name        text not null,
  kind        text not null check (kind in ('top_picks', 'category_order', 'kitchen_order')),
  item_ids    text[] not null default '{}',
  starts_at   time,
  ends_at     time,
  days        smallint[],
  valid_from  date,
  valid_until date,
  priority    int not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint curations_window_pair check ((starts_at is null) = (ends_at is null)),
  constraint curations_days_sane check (days is null or days <@ array[0,1,2,3,4,5,6]::smallint[]),
  constraint curations_dates_sane check (valid_from is null or valid_until is null or valid_from <= valid_until),
  constraint curations_size check (cardinality(item_ids) <= 60)
);

alter table public.curations enable row level security;
revoke all on public.curations from anon, authenticated;
grant select, insert, update, delete on public.curations to authenticated;

drop policy if exists curations_super_all on public.curations;
create policy curations_super_all on public.curations
  for all to authenticated
  using ((select public.is_super_admin())) with check ((select public.is_super_admin()));

-- Every open menu refetches when a schedule changes, as for dishes.
drop trigger if exists curations_changed on public.curations;
create trigger curations_changed
  after insert or update or delete on public.curations
  for each statement execute function public.menu_changed();

-- Is a schedule on at this instant? Pure, so it can be checked below.
create or replace function public.curation_is_on(
  p_starts     time,
  p_ends       time,
  p_days       smallint[],
  p_from       date,
  p_until      date,
  p_at         timestamptz default now()
) returns boolean
language sql
immutable
set search_path = public
as $$
  with ist as (select (p_at at time zone 'Asia/Kolkata') as t)
  select
    -- a window past midnight belongs to the day it started on, so 01:00 on
    -- Saturday is still Friday's 22:00 - 02:00 window
    (p_days is null or (extract(dow from
        case when p_starts is not null and p_starts > p_ends and ist.t::time < p_ends
             then ist.t - interval '1 day' else ist.t end))::smallint = any (p_days))
    and (p_from  is null or ist.t::date >= p_from)
    and (p_until is null or ist.t::date <= p_until)
    and (p_starts is null
         or p_starts = p_ends
         or (p_starts < p_ends and ist.t::time >= p_starts and ist.t::time < p_ends)
         or (p_starts > p_ends and (ist.t::time >= p_starts or ist.t::time < p_ends)))
  from ist;
$$;

revoke all on function public.curation_is_on(time, time, smallint[], date, date, timestamptz) from public;
grant execute on function public.curation_is_on(time, time, smallint[], date, date, timestamptz)
  to anon, authenticated;

-- The one schedule of each kind in effect right now. Names travel too, so the
-- admin's preview can say which schedule is live; guests are not shown them.
create or replace function public.get_curation()
returns table (kind text, item_ids text[], curation_id text, name text)
language sql
security definer
set search_path = public
stable
as $$
  select distinct on (c.kind) c.kind, c.item_ids, c.id, c.name
    from public.curations c
   where c.is_active
     and public.curation_is_on(c.starts_at, c.ends_at, c.days, c.valid_from, c.valid_until)
   order by c.kind, c.priority desc, c.updated_at desc;
$$;

revoke all on function public.get_curation() from public;
grant execute on function public.get_curation() to anon, authenticated;

-- ---------------------------------------------------------------- self-check
do $$
declare
  cases constant jsonb := jsonb_build_array(
    -- starts, ends, days, from, until, instant (UTC), expected, why
    jsonb_build_array(null,    null,    null,    null,         null,         '2026-12-10T06:30:00Z', true,  'no limits at all'),
    jsonb_build_array('07:00', '11:00', null,    null,         null,         '2026-12-10T02:30:00Z', true,  '08:00 IST in 07-11'),
    jsonb_build_array('07:00', '11:00', null,    null,         null,         '2026-12-10T06:30:00Z', false, '12:00 IST outside 07-11'),
    jsonb_build_array('22:00', '02:00', null,    null,         null,         '2026-12-10T19:30:00Z', true,  '01:00 IST in 22-02'),
    jsonb_build_array('22:00', '02:00', null,    null,         null,         '2026-12-10T06:30:00Z', false, '12:00 IST outside 22-02'),
    -- 2026-12-11 is a Friday (dow 5); 01:00 IST Saturday 12th belongs to Friday
    jsonb_build_array('22:00', '02:00', '[5]',   null,         null,         '2026-12-11T19:30:00Z', true,  'Friday night window, early Saturday'),
    jsonb_build_array('22:00', '02:00', '[6]',   null,         null,         '2026-12-11T19:30:00Z', false, 'Saturday window not yet open'),
    jsonb_build_array(null,    null,    '[0,6]', null,         null,         '2026-12-10T06:30:00Z', false, 'weekend only, on a Thursday'),
    jsonb_build_array(null,    null,    null,    '2026-12-20', null,         '2026-12-10T06:30:00Z', false, 'not started yet'),
    jsonb_build_array(null,    null,    null,    null,         '2026-12-09', '2026-12-10T06:30:00Z', false, 'already over'),
    jsonb_build_array(null,    null,    null,    '2026-12-10', '2026-12-10', '2026-12-10T06:30:00Z', true,  'one-day schedule, on the day')
  );
  c jsonb;
  got boolean;
begin
  for c in select * from jsonb_array_elements(cases) loop
    select public.curation_is_on(
             (c ->> 0)::time, (c ->> 1)::time,
             case when c -> 2 = 'null'::jsonb then null
                  else array(select jsonb_array_elements_text((c ->> 2)::jsonb)::smallint) end,
             (c ->> 3)::date, (c ->> 4)::date, (c ->> 5)::timestamptz
           ) into got;
    if got is distinct from (c ->> 6)::boolean then
      raise exception 'curation_is_on wrong for %: expected %, got %', c ->> 7, c ->> 6, got;
    end if;
  end loop;
  raise notice 'curation_is_on: all % cases correct', jsonb_array_length(cases);
end $$;

-- The profile must not carry anything private.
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
