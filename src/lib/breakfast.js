import { supabase } from "./supabase";
import { ensureGuestSession, rememberReceipt } from "./orders";

/**
 * Scheduled breakfast (migration 0040).
 *
 * An accommodation partner schedules breakfast for a room on its credit; the
 * guest who scans that room's QR in the breakfast hours picks from the combos
 * of the price the partner chose. The guest is never told an amount: nothing
 * here asks for one and the database does not return one.
 */

/** "07:00:00" -> "7:00 AM" */
export const clock = (t) => {
  const [h, m] = String(t || "").split(":").map(Number);
  if (!Number.isFinite(h)) return "";
  return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/**
 * What the room's QR opens onto this morning, or null when nothing is
 * scheduled: { state: "upcoming" | "open" | "ordered", guests, starts_at,
 * ends_at, order_token, combos }.
 */
export async function fetchBreakfast(code) {
  if (!supabase || !code) return null;
  const { data, error } = await supabase.rpc("get_breakfast", { p_code: code });
  return error ? null : data;
}

/**
 * Orders the room's breakfast. `picks` is [{ id: comboId, qty }]. Resolves
 * { order_no, receipt_token }; throws a sentence the guest can act on.
 */
export async function placeBreakfastOrder({ code, picks, guest, note }) {
  await ensureGuestSession();
  const { data, error } = await supabase.functions.invoke("breakfast-order", {
    body: { code, items: picks, guest, note: note || null },
  });
  if (error) {
    const status = error.context?.status;
    const body = await error.context?.json?.().catch(() => null);
    if (status === 410) {
      throw new Error(
        body?.unavailable
          ? `Sorry, ${body.unavailable} is not available right now. Please choose another.`
          : "One of those breakfasts is not available right now. Please choose another.",
      );
    }
    if ((status === 409 || status === 422) && body?.error && /^[A-Z]/.test(body.error)) {
      throw new Error(body.error);
    }
    throw new Error("Could not place the order. Please try again.");
  }
  rememberReceipt(data.order_no, data.receipt_token);
  return data;
}

// ------------------------------------------------- the accommodation partner
/* The partner's page is opened with a private link; the token in it is the
   authorisation for everything below, and the database checks it every time. */

const said = (error) => {
  const m = error?.message ?? "";
  /* The database words its refusals for the person reading them. */
  return /^[A-Z].*[.!]$/.test(m) ? m : "Something went wrong. Please try again.";
};

/** Everything the partner's page shows, or null for a link that is not valid. */
export async function fetchPartnerDashboard(token) {
  if (!supabase) throw new Error("This page is unavailable right now.");
  const { data, error } = await supabase.rpc("partner_dashboard", { p_token: token });
  if (error) {
    /* not a uuid at all: the same as a link nobody was given */
    if (error.code === "22P02") return null;
    throw new Error("Could not load this page. Please check your connection and try again.");
  }
  return data;
}

export async function scheduleBreakfast(token, { roomId, from, to, guests, pricePaise, starts, ends }) {
  const { data, error } = await supabase.rpc("partner_schedule_breakfast", {
    p_token: token,
    p_address_id: roomId,
    p_from: from,
    p_to: to,
    p_guests: guests,
    p_price_paise: pricePaise,
    p_starts: starts,
    p_ends: ends,
  });
  if (error) throw new Error(said(error));
  return data;
}

export async function cancelBreakfast(token, bookingIds) {
  const { data, error } = await supabase.rpc("partner_cancel_breakfast", {
    p_token: token,
    p_booking_ids: bookingIds,
  });
  if (error) throw new Error(said(error));
  return data;
}

// ------------------------------------------- shown to partners and the admin
/** "2026-12-13" -> "Sun, 13 Dec": read as a calendar date, never as an instant. */
export const dayLabel = (iso) => {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
};

/** Where a scheduled morning stands (breakfast_state, migration 0040). */
export const BOOKING_STATE = {
  upcoming: { label: "Scheduled", tone: "info" },
  open: { label: "Open now", tone: "gold" },
  ordered: { label: "Ordered", tone: "ok" },
  missed: { label: "Not ordered", tone: "bad" },
  cancelled: { label: "Cancelled", tone: "muted" },
};

/**
 * Whether a morning counts against the partner yet. It is reserved until its
 * hours open and charged from then on, ordered or not. One ordered before
 * today's page was loaded is past its opening by definition.
 */
export const isCharged = (b) => ["open", "ordered", "missed"].includes(b.state);
