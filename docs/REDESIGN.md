# Kitchens-first redesign — notes

Working notes for the move from "one curated menu, kitchens hidden" to a
premium, kitchens-first ordering app for Vrindavan. Written before the code;
kept as the record of why the screens look the way they do.

## What changes in the business rule

| Before | Now |
|---|---|
| The guest never learns which kitchen cooks a dish | Kitchens are the product: named, profiled, browsed |
| One order may be split across kitchens | **One kitchen per order** |
| Category order floats by time of day | The super admin schedules what leads, by time of day |

Everything else stands: vegetarian only, pre-paid (or the existing cash on
delivery), the QR id is the whole session, prices recomputed server-side,
WhatsApp fan-out to the kitchen, rider and accommodation partner.

## What the reference screens do well (and what we take)

1. **Home / discover** — a search bar that finds *both* dishes and
   restaurants; a "What's on your mind?" row of round dish pictures; offer
   banners as small, bright, scrollable cards; then the restaurant list.
   → Discover page at `/menu`: search, dish-type row, offers, top picks,
   filter chips, kitchen list.
2. **Dish-type filter** — tapping "Khichdi" shows every restaurant that makes
   khichdi. Useful precisely because several kitchens make the same dish.
   → Tapping a dish type lists that dish from each kitchen, grouped by kitchen.
3. **Restaurant card** — big square photo on the left with the offer painted
   on it, name, rating · time, cuisines, area · distance.
   → Kitchen card: photo, name, "Vrindavan Original" mark, cuisines, area,
   open/closed with hours, the kitchen's own top dish. No ratings and no
   delivery-time promises: we have no rating data and no measured times, and
   inventing either would break the "nothing fake" rule.
4. **Restaurant page** — a floating white profile card (Pure Veg tag, name,
   time | area, rating box), an offer row, an in-restaurant search, filter
   chips, "Top Picks" as large horizontal cards, then the categorised menu,
   with a floating black menu button that lists categories with counts.
   → Kitchen page with the same structure; the existing category sheet is
   the floating button.
5. **Restaurant info** (the dark screen) — address, hours, "live since",
   photos, legal name, licence numbers: transparency builds trust.
   → "About this kitchen" sheet: story, highlights (hygiene, ingredients),
   address, hours, serving since, FSSAI licence when the kitchen has one.
6. **Dish cards** — green veg mark, bestseller tag, struck-through price,
   protein/kcal line, ADD button overlapping the photo's lower edge.
   → Our dish card already follows this; it gains the kitchen's name where a
   dish is shown outside its kitchen (search, top picks, dish-type view).

Not taken: struck-through prices (we have no MRP to strike), "AD" labels,
ratings, delivery-time estimates, a Non Veg filter (vegetarian only).

## One kitchen per order

- Each cart line carries the kitchen it comes from.
- Adding a dish from a different kitchen opens a small dialog:
  **"Start a new cart?"** — "Your cart has dishes from *A*. We take one
  kitchen per order." — buttons **Go back** and **Start new cart**.
- The database refuses an order that spans kitchens (migration 0036), so the
  rule holds even against a stale or tampered client.
- Old saved carts (no kitchen on their lines) are dropped on load.

## Super admin curation

One table, `curations`. Each row is a schedule:

- **kind** — `top_picks` (dishes), `category_order` (categories),
  `kitchen_order` (kitchens)
- **items** — ids, in order
- **when** — a daily time window (may cross midnight; blank = all day),
  optional days of the week, optional date range
- **priority** — when two overlap, the higher wins

`get_curation()` returns the one schedule of each kind in effect right now
(IST). Anything a schedule does not name follows it in the normal order.
With no schedule live, top picks fall back to the most-loved dishes and
categories to the time-of-day ordering.

## Rollout order

1. Apply `0035` (additive: kitchen profile columns, `curations`,
   `get_kitchens`, `get_curation`, `get_menu` gains kitchen columns). The
   current live site keeps working on it.
2. Deploy the new frontend.
3. Apply `0036` (refuses multi-kitchen orders). Applied before step 2 it
   would refuse orders the old site still builds.
