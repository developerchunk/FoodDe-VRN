-- =============================================================================
-- 0036 — One kitchen per order
--
-- The site now builds a cart from a single kitchen (see docs/REDESIGN.md).
-- This makes the database hold the same line, so a stale tab or a hand-made
-- request cannot place an order that spans kitchens.
--
-- Apply AFTER the kitchens-first site is live. The site before it still lets
-- a guest mix kitchens, and those orders would be refused.
--
-- place_order writes one order_tickets row per kitchen (0010). A second row
-- for a different kitchen is exactly a mixed order, so the check sits there
-- (after insert, so it sees every row the one statement wrote):
-- the whole place_order call fails and nothing of the order is kept.
-- =============================================================================

begin;

create or replace function public.one_kitchen_per_order()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (select 1 from public.order_tickets t
              where t.order_id = new.order_id
                and t.kitchen_id <> new.kitchen_id) then
    raise exception 'an order can only have dishes from one kitchen'
      using errcode = '22023';
  end if;
  return null;
end $$;

revoke all on function public.one_kitchen_per_order() from public, anon, authenticated;

drop trigger if exists order_tickets_one_kitchen on public.order_tickets;
create trigger order_tickets_one_kitchen
  after insert on public.order_tickets
  for each row execute function public.one_kitchen_per_order();

commit;
