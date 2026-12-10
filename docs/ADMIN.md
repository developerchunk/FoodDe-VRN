# Admin site

`/admin` on the same deployment. It is a separate chunk, so guests never
download it. Who gets in is decided by the database (`admin_users`, migration
0018), not by the pages.

| Role | Sees |
|---|---|
| `admin` | Orders · Menu · Kitchens · Categories · Accommodation Partners · Delivery partners |
| `super_admin` | Top picks & order (scheduled top picks, category order and kitchen order by time of day — migration 0035) · Analytics (today / daily / weekly / monthly) · Activity (anonymous guest activity, any range or hours) · Coupons (the best eligible one applies itself) · Settings (delivery charge, packing charge, free-delivery threshold, minimum order, alerts number) — read-only everywhere else |

One person may hold both roles (one row each).

**Kitchens have a guest profile** (migration 0035): photo, tagline, cuisines,
story, highlights, "serving since", list order, the Vrindavan Original
mark and a **required Google Maps link** (Google Maps → Share → Copy link;
migrations 0038–0039), edited on the Kitchens page. Guests open the link
from "About restaurant"; a restaurant without one shows no map button, and
the stored coordinates are never used for it. Guests see only that and the FSSAI licence
— never the WhatsApp number, owner or GST. See docs/REDESIGN.md.

**Admin access lasts 30 minutes from signing in** (migration 0023). The
database checks the time of the Google sign-in carried in the session token, so
after 30 minutes every admin read, write and action is refused, whatever the
page does; the page shows the time left and, at the end, signs that browser out
and asks for Google again. Guests' sessions are not affected.

## Going live — in this order

1. **Apply the migrations** `0016` → `0020` in order (SQL editor or
   `supabase db push`). `0017` moves each rest house out of `addresses` into
   `places`; room ids — the codes on the stickers — do not change.
2. **Give people access.** Sign in at `/admin` once with each Google account
   (it will say "No admin access"), then:

   ```sql
   insert into public.admin_users (email, role) values
     ('owner@example.com', 'super_admin'),
     ('owner@example.com', 'admin'),
     ('ops@example.com',   'admin');
   ```

   Removing a row removes the access at the next page load.
3. **Google redirect.** Supabase → Authentication → URL Configuration → add
   `https://www.inroomdining.in/admin` (and the bare domain if it is served)
   to the redirect URLs, unless a `/**` wildcard is already there.
4. **Edge functions** — redeploy the ones that changed (see `docs/WHATSAPP.md`
   §3): `whatsapp-webhook`, `whatsapp-dispatch`, `payment-create-order`,
   `payment-verify`, `payment-webhook`. Schedule `whatsapp-dispatch` **every
   minute**.
5. **Templates** — submit the five new ones (`docs/WHATSAPP.md` §1). Until
   they are approved, kitchens and riders cannot receive Accept / Reject.
6. **Run** `npm run verify:security` — it now also checks the new tables,
   functions and a signed-in guest session.
7. **Settings** (super admin) — check the alerts number (default 9510471455), add delivery
   partners, and check every place's WhatsApp number.

## Notes

- **Dish photos** are cropped and compressed on the admin's device to a
  480×480 JPEG (~100 KB) before upload, into the public `menu-images` bucket.
- **Switching a dish off** saves at once and removes it from every open guest
  menu within a second or two (Realtime broadcast on the `menu` topic). A cart
  holding it is blocked at checkout, and payment is refused for it too.
- **QR stickers** are printed from Accommodation Partners (or downloaded one room at
  a time as SVG, or as a print-quality 1200×1600 PNG of the whole sticker) and always point at
  `VITE_SITE_URL` (default `https://www.inroomdining.in`), whichever address the
  admin is using.
- **`npm run import`** still loads kitchens and dishes from `csv/`, but only
  *adds* places and rooms — it never overwrites what admins edited.
- **Activity** (migration `0033`) counts what guests do — room scans, dishes
  opened, added and removed, checkout, pay taps, failed payments — by visit, a
  random id each browser tab makes up and forgets when it closes. It is never
  linked to a user, phone, email or order, and events are sent with the
  publishable key only, so the database never sees who is signed in. Local
  development logs events to the console instead of sending them. The table is
  closed to every API role; only the super admin's functions read it.
- **Cancelling an order does not refund it.** Refund in the Razorpay dashboard.
