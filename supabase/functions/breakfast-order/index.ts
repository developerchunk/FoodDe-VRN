/**
 * Places a room's scheduled breakfast and sends it to the kitchen now.
 *
 *   supabase functions deploy breakfast-order --use-api
 *
 * An accommodation partner schedules breakfast for a room on its credit
 * (migration 0040). The guest scans the room's QR, picks the breakfasts and
 * taps Order; the browser sends the room code and the picks here. The database
 * does the deciding (place_breakfast_order) and is called with the guest's own
 * session: it checks the room has breakfast scheduled for this morning, that
 * its hours are open, that every pick is of the price the partner chose, and
 * that there are no more picks than guests. Nothing is paid, so the order is
 * confirmed at once.
 *
 * This function exists for the second half, as order-cod does: sending the
 * kitchen's and the accommodation partner's messages straight away instead of
 * at the next minute's sweep.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors, json } from "../_shared/cors.ts";
import { dispatchInBackground } from "../_shared/fanout.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
const SERVICE_KEY =
  Deno.env.get("IRD_SUPABASE_SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

/* What the database says in words a guest can act on (errcode 22023, raised
   by place_breakfast_order). Anything else is ours to fix, not theirs to read. */
const FOR_GUEST = [
  /^There is no breakfast scheduled/,
  /^Breakfast for this room/,
  /^Breakfast time for this room/,
  /^Breakfast is scheduled for/,
  /^One of those breakfasts/,
  /^Please choose every breakfast/,
  /^Choose your breakfast/,
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ") || !ANON_KEY) return json({ error: "not signed in" }, 401);

  let body: { code?: string; items?: unknown; guest?: unknown; note?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "expected a json body" }, 400);
  }
  const code = String(body.code ?? "").toLowerCase();
  if (!/^[a-z0-9]{4,20}$/.test(code)) return json({ error: "a room code is required" }, 400);
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 40) {
    return json({ error: "choose your breakfast first" }, 400);
  }

  const asGuest = createClient(SUPABASE_URL!, ANON_KEY, {
    auth: { persistSession: false },
    global: { headers: { authorization: auth } },
  });
  const { data, error } = await asGuest.rpc("place_breakfast_order", {
    p_code: code,
    p_items: body.items,
    p_guest: body.guest ?? {},
    p_note: typeof body.note === "string" ? body.note.slice(0, 300) : null,
  });
  if (error) {
    /* A dish in a combo switched off, or its restaurant closed, since the page
       loaded: 410, as for an ordinary order, so the page can name it. */
    const gone = error.message.match(/no longer available: (.*)$/);
    if (gone) return json({ error: "no longer available", unavailable: gone[1] }, 410);
    if (FOR_GUEST.some((re) => re.test(error.message))) {
      return json({ error: error.message }, 409);
    }
    if (/a name is required|mobile number is required/.test(error.message)) {
      return json({ error: "Please check your name and WhatsApp number." }, 422);
    }
    console.error("place_breakfast_order failed", error.message);
    return json({ error: "could not place that order" }, 422);
  }

  const db = createClient(SUPABASE_URL!, SERVICE_KEY!, { auth: { persistSession: false } });
  if (data?.order_id && !data.already) dispatchInBackground(db, data.order_id);
  return json({
    placed: true,
    order_no: data?.order_no,
    receipt_token: data?.receipt_token,
    status: data?.status,
  });
});
