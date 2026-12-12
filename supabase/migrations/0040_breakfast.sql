-- =============================================================================
-- 0040 — scheduled breakfast, on the Accommodation Partner's credit
--
-- An Accommodation Partner (AP) schedules breakfast for a room: how many
-- guests, a price per guest, the mornings, and the hours it may be ordered in
-- (07:00-11:00 unless they say otherwise). A guest who scans that room's QR in
-- those hours is shown the breakfast combos of that price -- and only that
-- price -- without any amount, picks one per guest from a single restaurant,
-- and orders. Nobody pays at the door: the AP owes it.
--
-- Who does what
--   super admin  builds the combos (each from one restaurant's dishes), sets
--                each AP's credit line (Rs 2000 to begin with), and records
--                what the AP pays: settlements, deposits, adjustments.
--   AP           opens its private link, /partner/<token>, and schedules or
--                cancels. Holding the link is the authorisation, as the
--                receipt token is for a guest. The super admin can replace it.
--   guest        get_breakfast(room code) and place_breakfast_order().
--
-- The money
--   A morning's amount is guests x price, whatever the guest then orders.
--   Scheduling RESERVES it against the AP's credit, and is refused if the
--   credit cannot cover it. Until the hours open the AP may cancel and the
--   reservation is released. From the moment they open it is CHARGED in full:
--   all ordered, some ordered or none ordered, nothing comes back.
--
--     available = credit line + payments - every morning not cancelled
--     owed      = mornings whose hours have opened - payments
--
--   Both are worked out from the rows each time, so no clock has to run to
--   move a reservation into a charge.
--
-- The order
--   A breakfast order is an ordinary order with payment_method 'credit': it is
--   confirmed the moment it is placed (status 'paid', as cash on delivery is)
--   and travels the same kitchen -> rider -> room path. Its amounts are kept on
--   the order for the business, and never returned to the guest.
-- =============================================================================

begin;

-- ---------------------------------------------------------------- small tools
create or replace function public.ist_today()
returns date language sql stable
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- A date and a time of day in Vrindavan, as an instant.
create or replace function public.ist_instant(p_date date, p_time time)
returns timestamptz language sql stable
as $$ select (p_date + p_time) at time zone 'Asia/Kolkata' $$;

-- Paise as words for a message a person reads: Rs 1200, or Rs 1200.50.
create or replace function public.rs(p_paise bigint)
returns text language sql immutable
as $$
  select '₹' || case when p_paise % 100 = 0 then (p_paise / 100)::text
                     else to_char(p_paise / 100.0, 'FM99999990.00') end
$$;

revoke all on function public.ist_today()               from public, anon, authenticated;
revoke all on function public.ist_instant(date, time)   from public, anon, authenticated;
revoke all on function public.rs(bigint)                from public, anon, authenticated;

-- ------------------------------------------------------- the AP's account
-- Kept apart from `places`, which the admin role may edit freely: the link and
-- the credit line are the super admin's, and are reached only through the
-- functions below.
create table if not exists public.partner_accounts (
  place_id            text primary key references public.places (id) on delete cascade,
  -- /partner/<token>
  token               uuid not null unique default gen_random_uuid(),
  credit_limit_paise  int  not null default 200000 check (credit_limit_paise >= 0),
  created_at          timestamptz not null default now()
);
alter table public.partner_accounts enable row level security;
revoke all on public.partner_accounts from anon, authenticated;

insert into public.partner_accounts (place_id)
select p.id from public.places p
on conflict (place_id) do nothing;

-- Every new AP gets its account with it.
create or replace function public.places_open_account()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.partner_accounts (place_id) values (new.id)
  on conflict (place_id) do nothing;
  return null;
end $$;
revoke all on function public.places_open_account() from public, anon, authenticated;

drop trigger if exists places_open_account on public.places;
create trigger places_open_account
  after insert on public.places
  for each row execute function public.places_open_account();

-- What the AP has paid in. Positive is in the AP's favour; only an adjustment
-- may go the other way.
create table if not exists public.partner_ledger (
  id            bigint generated always as identity primary key,
  place_id      text not null references public.places (id),
  kind          text not null check (kind in ('settlement', 'deposit', 'adjustment')),
  amount_paise  int  not null check (amount_paise <> 0),
  note          text,
  created_by    text,
  created_at    timestamptz not null default now(),
  check (kind = 'adjustment' or amount_paise > 0)
);
create index if not exists partner_ledger_place_idx on public.partner_ledger (place_id, created_at);
alter table public.partner_ledger enable row level security;
revoke all on public.partner_ledger from anon, authenticated;

-- ------------------------------------------------------------------ combos
create table if not exists public.breakfast_combos (
  id           text primary key default public.new_code(),
  kitchen_id   text not null references public.kitchens (id),
  name         text not null check (length(trim(name)) between 3 and 60),
  description  text,
  -- per guest; the AP's price for a room decides which combos its guest sees
  price_paise  int  not null check (price_paise > 0 and price_paise % 100 = 0),
  is_active    boolean not null default true,
  sort_order   int  not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists breakfast_combos_price_idx on public.breakfast_combos (price_paise);

create table if not exists public.breakfast_combo_items (
  combo_id      text not null references public.breakfast_combos (id) on delete cascade,
  menu_item_id  text not null references public.menu_items (id),
  qty           int  not null default 1 check (qty between 1 and 10),
  primary key (combo_id, menu_item_id)
);

alter table public.breakfast_combos      enable row level security;
alter table public.breakfast_combo_items enable row level security;
revoke all on public.breakfast_combos, public.breakfast_combo_items from anon, authenticated;
-- Read by the super admin's page; written only through admin_save_breakfast_combo.
grant select on public.breakfast_combos, public.breakfast_combo_items to authenticated;

drop policy if exists breakfast_combos_super_read on public.breakfast_combos;
create policy breakfast_combos_super_read on public.breakfast_combos
  for select to authenticated using ((select public.is_super_admin()));
drop policy if exists breakfast_combo_items_super_read on public.breakfast_combo_items;
create policy breakfast_combo_items_super_read on public.breakfast_combo_items
  for select to authenticated using ((select public.is_super_admin()));

-- ---------------------------------------------------------------- bookings
-- One row per room per morning. A stay of three nights is three rows sharing a
-- group_id, each charged and cancellable by itself.
create table if not exists public.breakfast_bookings (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null,
  place_id      text not null references public.places (id),
  address_id    text not null references public.addresses (id),
  serve_date    date not null,
  starts_at     time not null default '07:00',
  ends_at       time not null default '11:00',
  guests        int  not null check (guests between 1 and 20),
  price_paise   int  not null check (price_paise > 0),
  amount_paise  int  not null,
  order_id      uuid references public.orders (id) on delete set null,
  cancelled_at  timestamptz,
  created_at    timestamptz not null default now(),
  check (ends_at > starts_at),
  check (amount_paise = guests * price_paise)
);
-- A room has one breakfast a morning.
create unique index if not exists breakfast_bookings_room_day_uniq
  on public.breakfast_bookings (address_id, serve_date) where cancelled_at is null;
create index if not exists breakfast_bookings_place_idx
  on public.breakfast_bookings (place_id, serve_date);

alter table public.breakfast_bookings enable row level security;
revoke all on public.breakfast_bookings from anon, authenticated;

-- ------------------------------------------------------------------- orders
alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check
  check (payment_method in ('online', 'cod', 'credit'));

alter table public.order_items
  add column if not exists combo_id text references public.breakfast_combos (id);

-- 0025's, except that a breakfast on credit has no minimum: one guest at the
-- lowest price is a whole order.
create or replace function public.enforce_min_order()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_min int := public.charge_setting('min_order_paise', 6000);
begin
  if new.payment_method = 'credit' then
    return new;
  end if;
  if new.subtotal_paise < v_min then
    raise exception 'The minimum order is ₹%. Please add a little more to your order.',
      case when v_min % 100 = 0 then (v_min / 100)::text
           else to_char(v_min / 100.0, 'FM999990.00') end
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.enforce_min_order() from public, anon, authenticated;

-- 0019's, except that the guest of a breakfast on credit is not sent the
-- "confirmed and paid, total paid" message: they paid nothing and are never
-- shown the amount. They still hear when it is accepted, on its way and
-- delivered.
create or replace function public.queue_order_messages(p_order_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before int;
begin
  select count(*) into v_before from public.message_log where order_id = p_order_id;

  perform public.queue_message(t.order_id, 'kitchen_order', 'kitchen', k.whatsapp_number,
                               'kitchen_order:' || t.order_id || ':' || k.id, k.id)
     from public.order_tickets t
     join public.kitchens k on k.id = t.kitchen_id
    where t.order_id = p_order_id;

  perform public.queue_message(o.id, 'property_order', 'property', p.whatsapp_number,
                               'property_order:' || o.id || ':')
     from public.orders o
     join public.addresses a on a.id = o.address_id
     join public.places    p on p.id = a.place_id
    where o.id = p_order_id;

  perform public.queue_message(o.id, 'guest_confirmation', 'guest', o.guest_phone,
                               'guest_confirmation:' || o.id || ':')
     from public.orders o
    where o.id = p_order_id
      and o.payment_method <> 'credit';

  return (select count(*) from public.message_log where order_id = p_order_id) - v_before;
end $$;
revoke all on function public.queue_order_messages(uuid) from public, anon, authenticated;

-- ------------------------------------------------------ where a morning stands
--   cancelled  the AP cancelled it before its hours opened
--   ordered    the guest has ordered (an order later cancelled does not count,
--              so the guest may order again while the hours last)
--   upcoming   its hours have not opened: reserved, still cancellable
--   open       inside its hours, not ordered yet: charged
--   missed     its hours passed with nothing ordered: charged all the same
create or replace function public.breakfast_state(b public.breakfast_bookings)
returns text
language sql stable set search_path = public
as $$
  select case
    when b.cancelled_at is not null then 'cancelled'
    when exists (select 1 from public.orders o
                  where o.id = b.order_id and o.status not in ('cancelled', 'failed'))
      then 'ordered'
    when now() <  public.ist_instant(b.serve_date, b.starts_at) then 'upcoming'
    when now() <  public.ist_instant(b.serve_date, b.ends_at)   then 'open'
    else 'missed'
  end
$$;
revoke all on function public.breakfast_state(public.breakfast_bookings) from public, anon, authenticated;

-- ------------------------------------------------------------- the AP's credit
create or replace function public.partner_credit(p_place_id text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'limit_paise',     a.credit_limit_paise,
    'charged_paise',   b.charged,
    'reserved_paise',  b.reserved,
    'paid_paise',      l.paid,
    'owed_paise',      b.charged - l.paid,
    'available_paise', a.credit_limit_paise + l.paid - b.charged - b.reserved
  )
  from public.partner_accounts a
  cross join lateral (
    select coalesce(sum(k.amount_paise) filter (
             where now() >= public.ist_instant(k.serve_date, k.starts_at)), 0)::bigint as charged,
           coalesce(sum(k.amount_paise) filter (
             where now() <  public.ist_instant(k.serve_date, k.starts_at)), 0)::bigint as reserved
      from public.breakfast_bookings k
     where k.place_id = a.place_id and k.cancelled_at is null
  ) b
  cross join lateral (
    select coalesce(sum(g.amount_paise), 0)::bigint as paid
      from public.partner_ledger g
     where g.place_id = a.place_id
  ) l
  where a.place_id = p_place_id;
$$;
revoke all on function public.partner_credit(text) from public, anon, authenticated;

-- A morning as the AP and the super admin are shown it.
create or replace function public.breakfast_booking_json(b public.breakfast_bookings)
returns jsonb
language sql stable set search_path = public
as $$
  select jsonb_build_object(
    'id',           b.id,
    'group_id',     b.group_id,
    'address_id',   b.address_id,
    'room_number',  (select a.room_number from public.addresses a where a.id = b.address_id),
    'serve_date',   b.serve_date,
    'starts_at',    b.starts_at,
    'ends_at',      b.ends_at,
    'guests',       b.guests,
    'price_paise',  b.price_paise,
    'amount_paise', b.amount_paise,
    'state',        public.breakfast_state(b),
    'order_no',     o.order_no,
    'order_status', o.status,
    'ordered_qty',  (select sum(i.qty) from public.order_items i where i.order_id = o.id),
    'cancelled_at', b.cancelled_at,
    'created_at',   b.created_at
  )
  from (select 1) one
  left join public.orders o
    on o.id = b.order_id and o.status not in ('cancelled', 'failed');
$$;
revoke all on function public.breakfast_booking_json(public.breakfast_bookings)
  from public, anon, authenticated;

-- The prices an AP may choose: those with at least one combo a guest could
-- actually be shown.
create or replace function public.breakfast_tiers()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'price_paise', t.price_paise,
           'combos',      t.combos,
           'names',       t.names) order by t.price_paise), '[]'::jsonb)
    from (
      select c.price_paise,
             count(*)::int as combos,
             jsonb_agg(c.name order by c.sort_order, c.name) as names
        from public.breakfast_combos c
        join public.kitchens k on k.id = c.kitchen_id
       where c.is_active and k.is_active
         and exists (select 1 from public.breakfast_combo_items i where i.combo_id = c.id)
       group by c.price_paise
    ) t;
$$;
revoke all on function public.breakfast_tiers() from public, anon, authenticated;

-- ================================================================== the AP
-- Which AP a link belongs to. Null for a link that was replaced, never
-- existed, or belongs to an AP that has been switched off.
create or replace function public.partner_place(p_token uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select a.place_id
    from public.partner_accounts a
    join public.places p on p.id = a.place_id
   where a.token = p_token and p.is_active;
$$;
revoke all on function public.partner_place(uuid) from public, anon, authenticated;

-- Everything the AP's page shows. Null when the link is not valid.
create or replace function public.partner_dashboard(p_token uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_place text := public.partner_place(p_token);
begin
  if v_place is null then
    return null;
  end if;

  return jsonb_build_object(
    'place',  (select jsonb_build_object('name', p.name, 'area', p.area)
                 from public.places p where p.id = v_place),
    'today',  public.ist_today(),
    'now',    now(),
    'rooms',  (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'room_number', a.room_number)
                                order by length(a.room_number), a.room_number), '[]'::jsonb)
                 from public.addresses a
                where a.place_id = v_place and a.is_active),
    'tiers',  public.breakfast_tiers(),
    'credit', public.partner_credit(v_place),
    -- everything still to come, and the last 45 days
    'bookings', (select coalesce(jsonb_agg(public.breakfast_booking_json(b)
                                   order by b.serve_date desc, b.created_at desc), '[]'::jsonb)
                   from public.breakfast_bookings b
                  where b.place_id = v_place
                    and b.serve_date >= public.ist_today() - 45),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', g.id, 'kind', g.kind, 'amount_paise', g.amount_paise,
                          'note', g.note, 'created_at', g.created_at)
                          order by g.created_at desc), '[]'::jsonb)
                   from (select * from public.partner_ledger
                          where place_id = v_place
                          order by created_at desc limit 50) g)
  );
end $$;
revoke all on function public.partner_dashboard(uuid) from public;
grant execute on function public.partner_dashboard(uuid) to anon, authenticated;

-- Schedules breakfast for one room, for every morning from p_from to p_to.
-- All of it or none of it: a morning already taken, or credit that cannot
-- cover the whole stay, refuses the lot.
create or replace function public.partner_schedule_breakfast(
  p_token       uuid,
  p_address_id  text,
  p_from        date,
  p_to          date,
  p_guests      int,
  p_price_paise int,
  p_starts      time default '07:00',
  p_ends        time default '11:00'
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_place   text := public.partner_place(p_token);
  v_room    public.addresses%rowtype;
  v_today   date := public.ist_today();
  v_days    int;
  v_total   bigint;
  v_avail   bigint;
  v_clash   date;
  v_group   uuid := gen_random_uuid();
begin
  if v_place is null then
    raise exception 'This link is no longer valid.' using errcode = '22023';
  end if;

  -- One schedule at a time per AP, so two tabs cannot both spend the same credit.
  perform 1 from public.partner_accounts where place_id = v_place for update;

  select * into v_room from public.addresses
   where id = p_address_id and place_id = v_place and is_active;
  if not found then
    raise exception 'Choose one of your rooms.' using errcode = '22023';
  end if;

  if p_from is null or p_to is null or p_from < v_today or p_to < p_from then
    raise exception 'Choose dates from today onwards.' using errcode = '22023';
  end if;
  v_days := p_to - p_from + 1;
  if v_days > 31 then
    raise exception 'Schedule at most 31 mornings at a time.' using errcode = '22023';
  end if;
  if p_guests is null or p_guests not between 1 and 20 then
    raise exception 'Guests must be between 1 and 20.' using errcode = '22023';
  end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts then
    raise exception 'The closing time must be after the opening time.' using errcode = '22023';
  end if;
  if p_from = v_today and now() >= public.ist_instant(v_today, p_ends) then
    raise exception 'Breakfast time for today has already passed. Start from tomorrow.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.breakfast_combos c
      join public.kitchens k on k.id = c.kitchen_id
     where c.is_active and k.is_active and c.price_paise = p_price_paise
       and exists (select 1 from public.breakfast_combo_items i where i.combo_id = c.id)
  ) then
    raise exception 'No breakfast is offered at that price.' using errcode = '22023';
  end if;

  select min(b.serve_date) into v_clash
    from public.breakfast_bookings b
   where b.address_id = v_room.id and b.cancelled_at is null
     and b.serve_date between p_from and p_to;
  if v_clash is not null then
    raise exception 'Room % already has breakfast scheduled for %. Cancel that first, or choose other dates.',
      v_room.room_number, to_char(v_clash, 'FMDD Mon')
      using errcode = '22023';
  end if;

  v_total := v_days::bigint * p_guests * p_price_paise;
  v_avail := (public.partner_credit(v_place) ->> 'available_paise')::bigint;
  if v_total > v_avail then
    raise exception 'Not enough credit. This needs % and % is available.',
      public.rs(v_total), public.rs(greatest(v_avail, 0))
      using errcode = '22023';
  end if;

  insert into public.breakfast_bookings
    (group_id, place_id, address_id, serve_date, starts_at, ends_at,
     guests, price_paise, amount_paise)
  select v_group, v_place, v_room.id, p_from + n, p_starts, p_ends,
         p_guests, p_price_paise, p_guests * p_price_paise
    from generate_series(0, v_days - 1) n;

  return jsonb_build_object(
    'group_id',     v_group,
    'mornings',     v_days,
    'amount_paise', v_total,
    'credit',       public.partner_credit(v_place)
  );
end $$;
revoke all on function public.partner_schedule_breakfast(uuid, text, date, date, int, int, time, time)
  from public;
grant execute on function public.partner_schedule_breakfast(uuid, text, date, date, int, int, time, time)
  to anon, authenticated;

-- Cancels mornings whose hours have not opened, and releases their credit.
-- Once the hours open a morning is charged and stays charged.
create or replace function public.partner_cancel_breakfast(p_token uuid, p_booking_ids uuid[])
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_place text := public.partner_place(p_token);
  v_done  int;
begin
  if v_place is null then
    raise exception 'This link is no longer valid.' using errcode = '22023';
  end if;

  update public.breakfast_bookings b
     set cancelled_at = now()
   where b.id = any (p_booking_ids)
     and b.place_id = v_place
     and b.cancelled_at is null
     and now() < public.ist_instant(b.serve_date, b.starts_at);
  get diagnostics v_done = row_count;

  if v_done = 0 then
    raise exception 'That breakfast has already opened, so it can no longer be cancelled.'
      using errcode = '22023';
  end if;

  return jsonb_build_object('cancelled', v_done, 'credit', public.partner_credit(v_place));
end $$;
revoke all on function public.partner_cancel_breakfast(uuid, uuid[]) from public;
grant execute on function public.partner_cancel_breakfast(uuid, uuid[]) to anon, authenticated;

-- ================================================================ the guest
-- What a room's QR opens onto this morning. Null when nothing is scheduled.
-- No amount is returned in any form: not the price, not the AP's total.
create or replace function public.get_breakfast(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_b      public.breakfast_bookings%rowtype;
  v_state  text;
  v_token  uuid;
begin
  select b.* into v_b
    from public.breakfast_bookings b
    join public.addresses a on a.id = b.address_id
    join public.places    p on p.id = a.place_id
   where b.address_id = p_code
     and b.serve_date = public.ist_today()
     and b.cancelled_at is null
     and a.is_active and p.is_active;
  if not found then
    return null;
  end if;

  v_state := public.breakfast_state(v_b);
  if v_state = 'missed' then
    return null;
  end if;

  -- The order page shows a name and a number, so it is offered only to the
  -- guest who placed it; anyone else in the room is told it has been ordered.
  if v_state = 'ordered' then
    select o.receipt_token into v_token
      from public.orders o
     where o.id = v_b.order_id and o.guest_user_id = auth.uid();
  end if;

  return jsonb_build_object(
    'state',       v_state,
    'guests',      v_b.guests,
    'starts_at',   v_b.starts_at,
    'ends_at',     v_b.ends_at,
    'order_token', v_token,
    'combos', case when v_state <> 'open' then '[]'::jsonb else (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id',           c.id,
               'name',         c.name,
               'description',  c.description,
               'kitchen_id',   k.id,
               'kitchen_name', k.place_name,
               -- the restaurant is open and every dish in it is switched on
               'available',    public.kitchen_is_open(k.opens_at, k.closes_at, k.is_sunday_off)
                               and not exists (
                                 select 1 from public.breakfast_combo_items i
                                   join public.menu_items m on m.id = i.menu_item_id
                                  where i.combo_id = c.id and not m.is_available),
               'items', (select coalesce(jsonb_agg(jsonb_build_object(
                                  'name', m.name, 'qty', i.qty, 'image_url', m.image_url)
                                  order by m.sort_order, m.name), '[]'::jsonb)
                           from public.breakfast_combo_items i
                           join public.menu_items m on m.id = i.menu_item_id
                          where i.combo_id = c.id)
             ) order by k.sort_order, k.place_name, c.sort_order, c.name), '[]'::jsonb)
        from public.breakfast_combos c
        join public.kitchens k on k.id = c.kitchen_id
       where c.is_active and k.is_active
         and c.price_paise = v_b.price_paise
         and exists (select 1 from public.breakfast_combo_items i where i.combo_id = c.id)
    ) end
  );
end $$;
revoke all on function public.get_breakfast(text) from public;
grant execute on function public.get_breakfast(text) to anon, authenticated;

-- Places the room's breakfast: up to one combo per guest, all from one
-- restaurant, all of the price the AP chose. It is confirmed at once -- there
-- is nothing to pay -- so it queues the kitchen's and the AP's messages here.
create or replace function public.place_breakfast_order(
  p_code   text,
  p_items  jsonb,       -- [{"id": "<combo id>", "qty": 2}, ...]
  p_guest  jsonb,       -- {"name", "phone"}
  p_note   text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid      uuid := auth.uid();
  v_b        public.breakfast_bookings%rowtype;
  v_prev     public.orders%rowtype;
  v_state    text;
  v_name     text := trim(coalesce(p_guest ->> 'name', ''));
  v_phone    text := regexp_replace(coalesce(p_guest ->> 'phone', ''), '\D', '', 'g');
  v_lines    jsonb;
  v_asked    int;
  v_found    int;
  v_qty      int;
  v_kitchens int;
  v_bad      text;
  v_subtotal int;
  v_order_id uuid;
  v_order_no text;
  v_token    uuid;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;

  select b.* into v_b
    from public.breakfast_bookings b
    join public.addresses a on a.id = b.address_id
    join public.places    p on p.id = a.place_id
   where b.address_id = p_code
     and b.serve_date = public.ist_today()
     and b.cancelled_at is null
     and a.is_active and p.is_active
     for update of b;
  if not found then
    raise exception 'There is no breakfast scheduled for this room today.' using errcode = '22023';
  end if;

  v_state := public.breakfast_state(v_b);
  if v_state = 'ordered' then
    select * into v_prev from public.orders where id = v_b.order_id;
    -- A double tap or a retry by the same guest: the first order stands.
    if v_prev.guest_user_id = v_uid then
      return jsonb_build_object('order_id', v_prev.id, 'order_no', v_prev.order_no,
                                'receipt_token', v_prev.receipt_token,
                                'status', v_prev.status, 'already', true);
    end if;
    raise exception 'Breakfast for this room has already been ordered.' using errcode = '22023';
  elsif v_state = 'upcoming' then
    raise exception 'Breakfast for this room opens at %.', to_char(v_b.starts_at, 'FMHH12:MI AM')
      using errcode = '22023';
  elsif v_state <> 'open' then
    raise exception 'Breakfast time for this room has ended.' using errcode = '22023';
  end if;

  if length(v_name) < 3 then
    raise exception 'a name is required' using errcode = '22023';
  end if;
  if v_phone !~ '^[6-9][0-9]{9}$' then
    raise exception 'a valid 10-digit mobile number is required' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Choose your breakfast first.' using errcode = '22023';
  end if;

  with req as (
    select i ->> 'id' as id, sum(greatest(coalesce((i ->> 'qty')::int, 0), 0)) as qty
      from jsonb_array_elements(p_items) i
     group by i ->> 'id'
    having sum(greatest(coalesce((i ->> 'qty')::int, 0), 0)) > 0
  )
  select (select count(*) from req),
         count(*),
         coalesce(sum(r.qty), 0),
         count(distinct c.kitchen_id),
         coalesce(jsonb_agg(jsonb_build_object(
           'id',          c.id,
           'kitchen_id',  c.kitchen_id,
           'price_paise', c.price_paise,
           'qty',         r.qty,
           'name',        c.name || coalesce(' (' || (
                            select string_agg(
                                     case when i.qty > 1 then i.qty || ' × ' else '' end || m.name,
                                     ', ' order by m.sort_order, m.name)
                              from public.breakfast_combo_items i
                              join public.menu_items m on m.id = i.menu_item_id
                             where i.combo_id = c.id) || ')', ''),
           'ok',          public.kitchen_is_open(k.opens_at, k.closes_at, k.is_sunday_off)
                          and exists (select 1 from public.breakfast_combo_items i
                                       where i.combo_id = c.id)
                          and not exists (
                            select 1 from public.breakfast_combo_items i
                              join public.menu_items m on m.id = i.menu_item_id
                             where i.combo_id = c.id and not m.is_available)
         )), '[]'::jsonb)
    into v_asked, v_found, v_qty, v_kitchens, v_lines
    from req r
    join public.breakfast_combos c
      on c.id = r.id and c.is_active and c.price_paise = v_b.price_paise
    join public.kitchens k on k.id = c.kitchen_id and k.is_active;

  if v_found = 0 or v_found <> v_asked then
    raise exception 'One of those breakfasts is no longer offered. Please choose again.'
      using errcode = '22023';
  end if;
  if v_qty > v_b.guests then
    raise exception 'Breakfast is scheduled for % guests. Please choose up to %.', v_b.guests, v_b.guests
      using errcode = '22023';
  end if;
  if v_kitchens > 1 then
    raise exception 'Please choose every breakfast from one restaurant.' using errcode = '22023';
  end if;

  select string_agg(l.name, ', ') into v_bad
    from jsonb_to_recordset(v_lines) as l(name text, ok boolean)
   where not l.ok;
  if v_bad is not null then
    raise exception 'no longer available: %', v_bad using errcode = '22023';
  end if;

  select sum(l.price_paise * l.qty) into v_subtotal
    from jsonb_to_recordset(v_lines) as l(price_paise int, qty int);

  v_order_no := 'IRD-'
    || to_char(now() at time zone 'Asia/Kolkata', 'YYMMDD') || '-'
    || upper(substr(public.new_code(), 1, 4));
  v_token := gen_random_uuid();

  insert into public.orders (
    order_no, receipt_token, address_id, guest_user_id,
    guest_name, guest_phone, status, payment_method, paid_at,
    subtotal_paise, discount_paise, delivery_paise, packing_paise, tax_paise,
    total_paise, note
  ) values (
    v_order_no, v_token, v_b.address_id, v_uid,
    v_name, v_phone, 'paid', 'credit', now(),
    v_subtotal, 0, 0, 0, 0,
    v_subtotal, nullif(trim(coalesce(p_note, '')), '')
  ) returning id into v_order_id;

  insert into public.order_items
    (order_id, combo_id, kitchen_id, name_snapshot, unit_price_paise, qty, line_total_paise)
  select v_order_id, l.id, l.kitchen_id, l.name, l.price_paise, l.qty, l.price_paise * l.qty
    from jsonb_to_recordset(v_lines)
      as l(id text, kitchen_id text, name text, price_paise int, qty int);

  insert into public.order_tickets (order_id, kitchen_id)
  select distinct v_order_id, l.kitchen_id
    from jsonb_to_recordset(v_lines) as l(kitchen_id text);

  update public.breakfast_bookings set order_id = v_order_id where id = v_b.id;

  perform public.queue_order_messages(v_order_id);

  return jsonb_build_object('order_id', v_order_id, 'order_no', v_order_no,
                            'receipt_token', v_token, 'status', 'paid', 'already', false);
end $$;
revoke all on function public.place_breakfast_order(text, jsonb, jsonb, text) from public, anon;
grant execute on function public.place_breakfast_order(text, jsonb, jsonb, text) to authenticated;

-- ---------------------------------------------- what the guest may read back
-- 0031's receipt, except that an order on the AP's credit gives back no
-- amounts at all. The page then shows what is coming and where it is, and
-- nothing about what it cost.
create or replace function public.get_receipt(p_token uuid)
returns jsonb
language sql security definer set search_path = public stable
as $$
  select jsonb_build_object(
    'order_no', o.order_no, 'created_at', o.created_at, 'status', o.status,
    'place_name', p.name, 'room_number', a.room_number,
    'guest_name', o.guest_name, 'guest_phone', o.guest_phone,
    'note', o.note,
    'payment_method', o.payment_method,
    'collected_via',  o.collected_via,
    'is_paid',        case when o.payment_method = 'cod' then o.collected_at is not null
                           else o.paid_at is not null end,
    'subtotal_paise', case when c.credit then null else o.subtotal_paise end,
    'discount_paise', case when c.credit then null else o.discount_paise end,
    'coupon_code',    o.coupon_code,
    'delivery_paise', case when c.credit then null else o.delivery_paise end,
    'packing_paise',  case when c.credit then null else o.packing_paise end,
    'tax_paise',      case when c.credit then null else o.tax_paise end,
    'total_paise',    case when c.credit then null else o.total_paise end,
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id',   i.id,
               'name', i.name_snapshot, 'qty', i.qty,
               'unit_price_paise', case when c.credit then null else i.unit_price_paise end,
               'line_total_paise', case when c.credit then null else i.line_total_paise end
             ) order by i.name_snapshot), '[]'::jsonb)
        from public.order_items i where i.order_id = o.id)
  )
  from public.orders o
  join public.addresses a on a.id = o.address_id
  join public.places    p on p.id = a.place_id
  cross join lateral (select o.payment_method = 'credit' as credit) c
  where o.receipt_token = p_token;
$$;
revoke all on function public.get_receipt(uuid) from public;
grant execute on function public.get_receipt(uuid) to anon, authenticated;

-- 0032's history, with the same rule. Same columns, so this replaces it.
create or replace function public.get_my_orders()
returns table (
  order_no       text,
  receipt_token  uuid,
  status         public.order_status,
  total_paise    int,
  created_at     timestamptz,
  guest_name     text,
  via_email      boolean,
  items          jsonb,
  payment_method text,
  is_paid        boolean
)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_uid   uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;

  select lower(u.email) into v_email
    from auth.users u
   where u.id = v_uid
     and u.email is not null
     and u.email_confirmed_at is not null;

  return query
    select o.order_no, o.receipt_token, o.status,
           case when o.payment_method = 'credit' then null else o.total_paise end,
           o.created_at, o.guest_name,
           (o.guest_user_id is distinct from v_uid) as via_email,
           (select coalesce(jsonb_agg(jsonb_build_object(
                     'id',   i.id,
                     'name', i.name_snapshot, 'qty', i.qty,
                     'unit_price_paise',
                       case when o.payment_method = 'credit' then null else i.unit_price_paise end,
                     'line_total_paise',
                       case when o.payment_method = 'credit' then null else i.line_total_paise end
                   ) order by i.name_snapshot), '[]'::jsonb)
              from public.order_items i where i.order_id = o.id) as items,
           o.payment_method,
           case when o.payment_method = 'cod' then o.collected_at is not null
                else o.paid_at is not null end as is_paid
      from public.orders o
     where o.guest_user_id = v_uid
        or (v_email is not null
            and o.guest_email is not null
            and lower(o.guest_email) = v_email)
     order by o.created_at desc;
end $$;
revoke all on function public.get_my_orders() from public;
revoke all on function public.get_my_orders() from anon;
grant execute on function public.get_my_orders() to authenticated;

-- ========================================================= the super admin
create or replace function public.require_super_admin()
returns void language plpgsql stable set search_path = public as $$
begin
  if not public.is_super_admin() then
    raise exception 'Your account is not allowed to do that.' using errcode = '42501';
  end if;
end $$;
revoke all on function public.require_super_admin() from public, anon, authenticated;

-- Saves a combo and what is in it, together. Every dish must come from the
-- combo's own restaurant: an order goes to one kitchen.
create or replace function public.admin_save_breakfast_combo(p jsonb)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v_id      text := nullif(p ->> 'id', '');
  v_kitchen text := p ->> 'kitchen_id';
  v_items   jsonb := coalesce(p -> 'items', '[]'::jsonb);
  v_wrong   text;
begin
  perform public.require_super_admin();

  if not exists (select 1 from public.kitchens where id = v_kitchen) then
    raise exception 'Choose the restaurant this combo comes from.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'Add at least one dish to the combo.' using errcode = '22023';
  end if;

  select string_agg(coalesce(m.name, i ->> 'id'), ', ') into v_wrong
    from jsonb_array_elements(v_items) i
    left join public.menu_items m on m.id = i ->> 'id'
   where m.id is null or m.kitchen_id <> v_kitchen;
  if v_wrong is not null then
    raise exception 'Not from this restaurant: %', v_wrong using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.breakfast_combos
      (kitchen_id, name, description, price_paise, is_active, sort_order)
    values
      (v_kitchen, trim(p ->> 'name'), nullif(trim(coalesce(p ->> 'description', '')), ''),
       (p ->> 'price_paise')::int, coalesce((p ->> 'is_active')::boolean, true),
       coalesce((p ->> 'sort_order')::int, 0))
    returning id into v_id;
  else
    update public.breakfast_combos
       set kitchen_id  = v_kitchen,
           name        = trim(p ->> 'name'),
           description = nullif(trim(coalesce(p ->> 'description', '')), ''),
           price_paise = (p ->> 'price_paise')::int,
           is_active   = coalesce((p ->> 'is_active')::boolean, is_active),
           sort_order  = coalesce((p ->> 'sort_order')::int, sort_order),
           updated_at  = now()
     where id = v_id;
    if not found then
      raise exception 'That combo no longer exists.' using errcode = '22023';
    end if;
    delete from public.breakfast_combo_items where combo_id = v_id;
  end if;

  insert into public.breakfast_combo_items (combo_id, menu_item_id, qty)
  select v_id, i ->> 'id', sum(greatest(1, least(10, coalesce((i ->> 'qty')::int, 1))))
    from jsonb_array_elements(v_items) i
   group by i ->> 'id';

  return v_id;
end $$;
revoke all on function public.admin_save_breakfast_combo(jsonb) from public, anon;
grant execute on function public.admin_save_breakfast_combo(jsonb) to authenticated;

create or replace function public.admin_set_breakfast_combo_active(p_id text, p_active boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.require_super_admin();
  update public.breakfast_combos set is_active = p_active, updated_at = now() where id = p_id;
end $$;
revoke all on function public.admin_set_breakfast_combo_active(text, boolean) from public, anon;
grant execute on function public.admin_set_breakfast_combo_active(text, boolean) to authenticated;

-- A combo that has been ordered stays, switched off: past orders point at it.
create or replace function public.admin_delete_breakfast_combo(p_id text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public.require_super_admin();
  delete from public.breakfast_combos where id = p_id;
end $$;
revoke all on function public.admin_delete_breakfast_combo(text) from public, anon;
grant execute on function public.admin_delete_breakfast_combo(text) to authenticated;

-- Every AP with where its credit stands, its link, and what is scheduled.
create or replace function public.admin_partner_credit()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.require_super_admin();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'place_id',  p.id,
             'name',      p.name,
             'area',      p.area,
             'is_active', p.is_active,
             'token',     a.token,
             'credit',    public.partner_credit(p.id),
             'today',     (select count(*) from public.breakfast_bookings b
                            where b.place_id = p.id and b.cancelled_at is null
                              and b.serve_date = public.ist_today()),
             'upcoming',  (select count(*) from public.breakfast_bookings b
                            where b.place_id = p.id and b.cancelled_at is null
                              and b.serve_date > public.ist_today())
           ) order by p.name), '[]'::jsonb)
      from public.places p
      join public.partner_accounts a on a.place_id = p.id
  );
end $$;
revoke all on function public.admin_partner_credit() from public, anon;
grant execute on function public.admin_partner_credit() to authenticated;

-- One AP's statement: its mornings and its payments.
create or replace function public.admin_partner_statement(p_place_id text)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.require_super_admin();
  return jsonb_build_object(
    'credit',   public.partner_credit(p_place_id),
    'bookings', (select coalesce(jsonb_agg(public.breakfast_booking_json(b)
                                   order by b.serve_date desc, b.created_at desc), '[]'::jsonb)
                   from public.breakfast_bookings b
                  where b.place_id = p_place_id
                    and b.serve_date >= public.ist_today() - 180),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', g.id, 'kind', g.kind, 'amount_paise', g.amount_paise,
                          'note', g.note, 'created_by', g.created_by, 'created_at', g.created_at)
                          order by g.created_at desc), '[]'::jsonb)
                   from (select * from public.partner_ledger
                          where place_id = p_place_id
                          order by created_at desc limit 300) g)
  );
end $$;
revoke all on function public.admin_partner_statement(text) from public, anon;
grant execute on function public.admin_partner_statement(text) to authenticated;

-- A settlement (the AP paid what it owed) or a deposit (paid ahead) is always
-- money in. An adjustment may go either way, and says why.
create or replace function public.admin_record_partner_payment(
  p_place_id     text,
  p_kind         text,
  p_amount_paise int,
  p_note         text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  perform public.require_super_admin();
  if not exists (select 1 from public.partner_accounts where place_id = p_place_id) then
    raise exception 'No such accommodation partner.' using errcode = '22023';
  end if;
  if p_kind not in ('settlement', 'deposit', 'adjustment') then
    raise exception 'Choose settlement, deposit or adjustment.' using errcode = '22023';
  end if;
  if p_amount_paise is null or p_amount_paise = 0
     or (p_kind <> 'adjustment' and p_amount_paise < 0) then
    raise exception 'Enter an amount above zero.' using errcode = '22023';
  end if;
  if p_kind = 'adjustment' and nullif(trim(coalesce(p_note, '')), '') is null then
    raise exception 'An adjustment needs a note saying what it is for.' using errcode = '22023';
  end if;

  insert into public.partner_ledger (place_id, kind, amount_paise, note, created_by)
  values (p_place_id, p_kind, p_amount_paise, nullif(trim(coalesce(p_note, '')), ''),
          (select lower(email) from auth.users where id = auth.uid()));

  return public.partner_credit(p_place_id);
end $$;
revoke all on function public.admin_record_partner_payment(text, text, int, text) from public, anon;
grant execute on function public.admin_record_partner_payment(text, text, int, text) to authenticated;

create or replace function public.admin_set_credit_limit(p_place_id text, p_limit_paise int)
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  perform public.require_super_admin();
  if p_limit_paise is null or p_limit_paise < 0 then
    raise exception 'The credit line cannot be below zero.' using errcode = '22023';
  end if;
  update public.partner_accounts set credit_limit_paise = p_limit_paise where place_id = p_place_id;
  if not found then
    raise exception 'No such accommodation partner.' using errcode = '22023';
  end if;
  return public.partner_credit(p_place_id);
end $$;
revoke all on function public.admin_set_credit_limit(text, int) from public, anon;
grant execute on function public.admin_set_credit_limit(text, int) to authenticated;

-- A new link; the old one stops working at once.
create or replace function public.admin_reset_partner_link(p_place_id text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_token uuid;
begin
  perform public.require_super_admin();
  update public.partner_accounts set token = gen_random_uuid()
   where place_id = p_place_id
  returning token into v_token;
  if v_token is null then
    raise exception 'No such accommodation partner.' using errcode = '22023';
  end if;
  return v_token;
end $$;
revoke all on function public.admin_reset_partner_link(text) from public, anon;
grant execute on function public.admin_reset_partner_link(text) to authenticated;

-- ---------------------------------------------------------------- self-check
do $$
begin
  if exists (
    select 1 from information_schema.role_table_grants
     where table_schema = 'public'
       and table_name in ('partner_accounts', 'partner_ledger', 'breakfast_bookings')
       and grantee in ('anon', 'authenticated', 'PUBLIC')
  ) then
    raise exception 'an AP credit table is reachable from the browser';
  end if;
  if exists (
    select 1 from information_schema.role_routine_grants
     where routine_schema = 'public'
       and routine_name in ('partner_place', 'partner_credit', 'breakfast_tiers',
                            'breakfast_state', 'breakfast_booking_json',
                            'require_super_admin', 'places_open_account',
                            'queue_order_messages', 'enforce_min_order')
       and grantee in ('anon', 'authenticated', 'PUBLIC')
  ) then
    raise exception 'an internal breakfast function is callable from the browser';
  end if;
  if exists (
    select 1 from information_schema.role_routine_grants
     where routine_schema = 'public'
       and (routine_name like 'admin\_%breakfast%' or routine_name like 'admin\_%partner%'
            or routine_name in ('admin_set_credit_limit', 'place_breakfast_order'))
       and grantee in ('anon', 'PUBLIC')
  ) then
    raise exception 'a breakfast function that needs a session is callable without one';
  end if;
  if (select count(*) from public.places)
     <> (select count(*) from public.partner_accounts) then
    raise exception 'an accommodation partner has no account';
  end if;
  raise notice 'breakfast: tables closed, every AP has an account with a Rs 2000 credit line';
end $$;

commit;
