# IRD — In Room Dining

## What this business actually is

IRD is an **aggregator**, sold B2B to accommodation partners in Vrindavan (rest houses, guest houses and the like).
It owns neither end of the transaction:

- **It does not own the accommodation partners.** They are customers. Their name and address
  are what the guest sees.
- **It does not own the kitchens.** They are partners — a hand-picked few of
  Vrindavan's best for hygiene, food quality and taste, and its originals.
  Guests browse them by name, each with its own profile and menu.
- **It does not own delivery.** Delivery partners are messaged per order.

IRD is the layer in the middle: one interface, chosen kitchens, one order,
fanned out to whoever has to act on it.

> **Naming note — restaurants.** Partner kitchens are called **restaurants**
> in everything a guest reads (pages, dialogs, policies; `/restaurant/<id>`).
> Code, tables (`kitchens`) and the admin's Kitchens page keep "kitchen".

> **Naming note.** This was previously called a "rest house" (and "guest house",
> "place", "Places & rooms" in the admin). It is now an **Accommodation Partner**
> in all wording — admin screens, docs and this file. Code identifiers, database
> tables (`places`, `property`) and the `/admin/places` route keep the old names;
> they are never shown to anyone, so do not rename them for this reason alone.

## The guest journey

1. A QR code sits in each room of an accommodation partner. The code carries an opaque id.
2. Scanning it opens `/menu?id=<code>`, which resolves that id to a
   **property** (name, address from `address_map`) and a **room**. Both are
   shown to the guest — the name and room in the header, the name and full
   address in the footer.
3. The guest browses **kitchens** at `/menu` — search across dishes and
   kitchens, "What's on your mind?" (a kind of dish, shown from every kitchen
   that makes it), offers, top picks, the kitchen list — and orders from one
   restaurant's page at `/restaurant/<id>`, which carries its profile.
4. **One kitchen per order.** Adding a dish from a second kitchen asks
   "Start a new cart?" (Go back / Start new cart); the database refuses a
   mixed order too (migration 0036).
5. They pay, and **only then** is the order placed. Every order is pre-paid;
   nothing reaches a kitchen before payment is confirmed. (The one exception
   is a breakfast the accommodation partner scheduled — see below.)

## Scheduled breakfast — on the accommodation partner's credit

Migration 0040. The one order a guest does not pay for.

- **The accommodation partner (AP) schedules it** at its private page,
  `/partner/<token>`: a room, the number of guests, a price per guest, the
  mornings (a date range; each morning is its own booking) and the hours it
  may be ordered in (07:00–11:00 unless they change them). There is no
  sign-in — holding the link is the authorisation, and the super admin can
  replace it.
- **The super admin builds the combos** at `/admin/breakfast`. A combo is one
  guest's breakfast at a set price, made from the dishes of **one**
  restaurant. An AP can only choose a price that has a combo on offer.
- **The guest scans the room's QR in those hours and lands on `/breakfast`**,
  not the menu. They see the combos of exactly the price the AP chose — never
  a dearer or cheaper one — pick up to one per guest, all from one restaurant,
  and order. The full menu stays one tap away, paid for as usual; after
  ordering, the QR opens the ordinary menu again.
- **The guest is never shown an amount.** `get_breakfast()` returns none, and
  `get_receipt()` / `get_my_orders()` blank every amount on these orders. The
  guest has no receipt for one, and is not sent the "paid, total" message.
- **Credit.** Every AP has a credit line (₹2,000 to begin with; the super
  admin changes it per AP at `/admin/credit`). A morning costs guests × price
  whatever is then ordered. Scheduling *reserves* it and is refused if the
  credit cannot cover it. Until the hours open the AP may cancel and get it
  back; **from the moment they open it is charged in full** — all ordered,
  some ordered or none. The super admin records what the AP pays: a
  settlement, a deposit, or an adjustment.
  `available = credit line + payments − every morning not cancelled`.
- **The order itself is an ordinary order** with `payment_method = 'credit'`:
  confirmed the moment it is placed, then the same kitchen → rider → room
  path and the same WhatsApp messages (the AP's says it is on its credit).

## What happens on order — the fan-out

An order comes from one kitchen. On placement, **three kinds of WhatsApp
message** go out:

- **To the kitchen** — the items to cook.
- **To the delivery partner** — pick up from this kitchen, drop at this
  property, this room.
- **To the accommodation partner** — an order was placed for room N at this time.

The fan-out code still groups by kitchen (tickets are one per kitchen per
order); with one kitchen per order that is simply one ticket. Orders placed
before the change may still span kitchens.

## Where the menu comes from

Currently an Excel sheet. Each dish carries the kitchen that cooks it. That
sheet needs an import path into the database; the kitchen mapping is what makes
the kitchen pages and the order fan-out possible, so it is not optional
metadata. Each kitchen's public profile (photo, tagline, cuisines, story,
highlights, "Vrindavan Original") is edited in the admin's Kitchens page.

## What leads the screens — super admin schedules

`curations` (migration 0035) holds the super admin's schedules, edited at
`/admin/curation` ("Top picks & order"): the **Top picks** dishes, the
**category order** and the **kitchen order**, each for a daily time window,
chosen days and an optional date range, with a priority. `get_curation()`
returns the one of each kind live now (IST); named items come first and the
rest follow in the usual order (lib/curation.js). See docs/REDESIGN.md.

## Settled decisions

- **Vegetarian only.** Vrindavan is a pilgrimage city and its sacred zones
  prohibit meat. There is no non-veg on this menu, so Ember carries actions
  only — it is never a diet marker.
- **Brand is "In Room Dining", never "IRD" — with one exception.** The phone
  header (under 620px) cannot fit the full name, so there, and only there, the
  wordmark reads "IRD". Everywhere else — the desktop header, footer, page
  titles, receipts, WhatsApp messages, copy — it is spelled out in full. Do not
  take the phone header as licence to abbreviate anywhere else. The header
  carries the gold cloche mark and the name, then the accommodation partner's
  name with the room number beneath it. On a phone, once a room is known, the
  lockup shrinks to the cloche so the accommodation partner's name has room.
- **Pages:** `/` is a short home page; `/about` is About us with the founder's note (linked from the footer); the kitchens live at `/menu` (and at
  `/menu?id=<code>` for room links; the older `/r/<code>` stickers redirect there), each restaurant at `/restaurant/<id>` (old `/kitchen/<id>` links redirect). Copy is kept minimal and English only — no
  Hindi text.
- **Guests enter by scanning their room's QR, never from the home page.** The
  home page has no cart or orders link, and the floating cart bar is
  hidden there. Its one way to the menu is the "View menu" button in the
  hero, so people can browse before they arrive. Menu and Cart links in
  the header, the ☰ dropdown and the footer appear only once a room has been
  scanned in that session. `/menu` opened without a room still shows the full
  menu to browse; checkout is what asks for the room's QR.
- **Seller of record is In Room Dining.** GST and FSSAI registration are in
  progress; until the real numbers exist, **display none of In Room Dining's
  own licence numbers**. Never put placeholder or example numbers in the
  interface. A partner kitchen's own FSSAI licence, when entered in admin, is
  shown on its "About this kitchen" profile; its GST number never is.
- **No invented signals.** No star ratings, no delivery-time promises, no
  struck-through "original" prices — we have no data behind them. Badges come
  from real fields: Bestseller (`is_loved`), Vrindavan Original, open now.
- **Nothing in the interface may call itself a demo.** No "demo", "test mode",
  "sample", "nothing is actually charged", "no real orders are placed" — in any
  copy, heading, badge or ribbon. Guests scan a QR in a real room and real money
  moves. Wording like that also reaches Meta and Razorpay reviewers, who read the
  site while deciding whether to approve the business. If something genuinely is
  not finished, either finish it or leave it out — do not ship it with a label
  admitting it. This also means no component whose purpose is to fake progress:
  the order tracker reads the order's real status, never a timer.

## Architecture consequences

- **Single codebase, multi-tenant.** One deployment serves every property. There
  is no per-property build.
- **The QR id is the whole session context.** Property, address and room all
  derive from it.
- **Guests do not sign in** to order. Optional Google sign-in buys order
  history; anonymous Supabase auth carries guests who skip it.
- **Prices must be recomputed server-side.** Real money now moves, and the
  client cannot be trusted with a total.
- **QR ids must be opaque, not sequential.** Sequential ids let anyone
  enumerate every room in every property and order to rooms they are not in.
  Pre-payment is the other half of this defence: a prank order costs the prankster
  the price of the food.

## Conventions

- React + Vite, deployed on Vercel from `main` (auto-deploy — see the memory
  note about not pushing without being asked).
- Supabase for database, auth and edge functions.
- Colour is the IRD three-colour system: Deep Teal `#075B55` (brand, prices,
  navigation), Ember `#D95F3F` (add to cart, order actions), Gold
  `#D99A2B` (premium accents, ratings — used sparingly). Roughly 60% neutral
  ivory, 25% teal, 10% ember, 5% gold. Tokens live in `src/index.css`.
- Bill maths lives only in `computeBill()` so the cart, checkout, order and
  receipt can never disagree. Totals are exact, never rounded.
