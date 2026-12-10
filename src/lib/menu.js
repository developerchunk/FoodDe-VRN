import { supabase } from "./supabase";

/**
 * The menu, as the browser is allowed to see it.
 *
 * Everything comes from three functions, never a table read: `get_menu()`
 * (every dish, with the kitchen that cooks it and `is_available_now`, computed
 * from that kitchen's hours server-side in IST), `get_kitchens()` (each
 * kitchen's public profile -- the kitchens table itself, with its WhatsApp
 * numbers, stays closed) and `get_curation()` (what the super admin has
 * scheduled to lead right now).
 */

/* DishArt has no photographs to work from yet, so each dish is given an
   illustration chosen from its own name. Deterministic, so a dish does not
   change its picture between page loads. */
const BY_KEYWORD = [
  [/thali/i, "thali"],
  [/lassi|chaas|thandai|juice|shake|water/i, "drink"],
  [/coffee|tea|chai/i, "cup"],
  [/dosa|uttapam/i, "dosa"],
  [/noodle|hakka|chowmein/i, "noodles"],
  [/soup|shorba/i, "soup"],
  [/momo|dumpling/i, "momo"],
  [/roll|spring/i, "roll"],
  [/burger|sandwich/i, "burger"],
  [/pizza/i, "pizza"],
  [/fries|wedges/i, "fries"],
  [/chaat|bhalla|tikki/i, "chaat"],
  [/jalebi/i, "jalebi"],
  [/barfi|katli/i, "barfi"],
  [/peda|laddu|gulab|halwa|kheer|rabri|malpua|sweet/i, "sweet"],
  [/kachori|samosa|puri|vada|pakoda|bedai|idli/i, "fried"],
  [/roti|naan|paratha|kulcha|bread|bhatura/i, "bread"],
  [/rice|biryani|pulao|khichdi|chawal/i, "rice"],
  [/tikka|kadhai|dry|masala\s*dry/i, "kadhai"],
  [/makhan|mishri|curd|dahi/i, "leaf"],
  [/platter|combo|meal/i, "combo"],
];

const PALETTES = [
  ["#d9683a", "#b34a25", "#fdf6e3"],
  ["#e8c14e", "#c39a24", "#8e3c14"],
  ["#e7c27a", "#c99a45", "#fdf6e3"],
  ["#e2b64e", "#bd8a2a", "#4a7a3b"],
  ["#eec75c", "#d29b31", "#fffdf6"],
  ["#d9a95c", "#b0762c", "#fdf6e3"],
  ["#c98a2f", "#8e5a1a", "#efd9a6"],
];

const hash = (s) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

const artFor = (name, categoryName) => {
  const hay = `${name} ${categoryName}`;
  for (const [re, art] of BY_KEYWORD) if (re.test(hay)) return art;
  return "curry";
};

/* The sidebar glyph for a category, chosen from its name the same way. */
const CATEGORY_ICON = [
  [/thali|combo|meal/i, "thali"],
  [/south|dosa|idli/i, "dosa"],
  [/chinese|noodle|indo/i, "noodles"],
  [/rice|biryani|pulao/i, "bowl"],
  [/bread|roti|naan|paratha/i, "bread"],
  [/sweet|dessert|mithai/i, "sweet"],
  [/drink|beverage|lassi|shake|juice|tea|coffee/i, "cup"],
  [/snack|starter|chaat|street/i, "snack"],
  [/burger|sandwich|pizza|continental|fast/i, "burger"],
];

const iconFor = (name) =>
  CATEGORY_ICON.find(([re]) => re.test(name))?.[1] ?? "kadhai";

/* "07:00:00" -> "7" / "7:30". Compact on purpose: this sits on a dish card
   next to the price, and "7:00 am – 11:00 am" crowds it out. */
const clock12 = (t) => {
  if (!t) return null;
  const [h, m] = String(t).split(":").map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hour}` : `${hour}:${String(m).padStart(2, "0")}`;
};
const suffix = (t) => (Number(String(t).split(":")[0]) < 12 ? "am" : "pm");

/** "Breakfast · 7 – 11 am", "1 – 3 pm" for custom timing, or null when the
    dish is served all day. */
const mealWindow = (row) => {
  if (!row.meal_time || row.meal_time === "all_day") return null;
  if (!row.meal_starts_at || !row.meal_ends_at) return row.meal_label || null;
  const a = suffix(row.meal_starts_at);
  const b = suffix(row.meal_ends_at);
  /* Both in the same half of the day: say "am" once. */
  const from = a === b ? clock12(row.meal_starts_at) : `${clock12(row.meal_starts_at)} ${a}`;
  const hours = `${from} – ${clock12(row.meal_ends_at)} ${b}`;
  /* "Custom timing" is the admin's word for it; a guest only needs the hours. */
  return row.meal_time === "custom" ? hours : `${row.meal_label} · ${hours}`;
};

/** One row of `get_menu()`, in the shape the components expect. */
const shape = (row) => ({
  id: row.id,
  name: row.name,
  desc: row.description || "",
  /* money stays in integer paise the whole way through */
  pricePaise: row.price_paise,
  cat: row.category_slug,
  categoryName: row.category_name,
  sattvic: row.is_sattvic,
  spicy: row.is_spicy,
  loved: row.is_loved,
  imageUrl: row.image_url,
  availableNow: row.is_available_now,
  mealTime: row.meal_time || "all_day",
  /* null when served all day, so the card can simply not render the chip */
  mealWindow: mealWindow(row),
  /* the raw hours, for ranking categories by the time of day */
  mealStart: row.meal_time && row.meal_time !== "all_day" ? row.meal_starts_at : null,
  mealEnd: row.meal_time && row.meal_time !== "all_day" ? row.meal_ends_at : null,
  ingredients: row.ingredients,
  serves: row.cooking_time_mins ? `${row.cooking_time_mins} min` : null,
  art: artFor(row.name, row.category_name),
  palette: PALETTES[hash(row.id) % PALETTES.length],
  tags: [row.is_loved && "bestseller", row.is_spicy && "spicy"].filter(Boolean),
  /* a cart holds one kitchen's dishes, so every dish knows its kitchen */
  kitchenId: row.kitchen_id,
  kitchenName: row.kitchen_name,
  categoryId: row.category_id,
});

/* "07:00:00" -> "7 am", "19:30:00" -> "7:30 pm" */
export const clockText = (t) => (t ? `${clock12(t)} ${suffix(t)}` : null);

/** One row of `get_kitchens()`. */
const shapeKitchen = (row) => {
  const allDay = row.opens_at && row.opens_at === row.closes_at;
  return {
    id: row.id,
    name: row.name,
    tagline: row.tagline || "",
    about: row.about || "",
    cuisines: row.cuisines || [],
    coverUrl: row.cover_url || null,
    original: Boolean(row.is_original),
    sinceYear: row.since_year || null,
    highlights: (row.highlights || []).filter(Boolean),
    area: row.area || "",
    address: row.address || "",
    openNow: Boolean(row.is_open_now),
    sundayOff: Boolean(row.is_sunday_off),
    opensAt: clockText(row.opens_at),
    hours: allDay
      ? "Open 24 hours"
      : row.opens_at && row.closes_at
        ? `${clockText(row.opens_at)} – ${clockText(row.closes_at)}`
        : null,
    fssai: row.fssai_license || null,
    sort: row.sort_order ?? 0,
    dishCount: row.dish_count ?? 0,
    /* "View on map": the pin when the admin has set one (0037), else the
       address, else nothing */
    mapUrl:
      row.latitude != null && row.longitude != null
        ? `https://www.google.com/maps/search/?api=1&query=${row.latitude},${row.longitude}`
        : row.address
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              [row.name, row.address, row.area, "Vrindavan"].filter(Boolean).join(", "),
            )}`
          : null,
  };
};

/**
 * "Goes well with this": dishes from the kitchens already cooking something in
 * the cart, that can be ordered right now. The database chooses, because only
 * it knows which kitchen cooks what; only dish ids come back.
 */
export async function fetchPairings(itemIds) {
  if (!supabase || !itemIds.length) return [];
  const { data, error } = await supabase.rpc("get_pairings", {
    p_item_ids: itemIds,
    p_limit: 8,
  });
  return error ? [] : (data || []).map((r) => r.id);
}

const EMPTY = { items: [], categories: [], kitchens: [], curation: {} };

export async function fetchMenu() {
  if (!supabase) return { ...EMPTY, error: "not-configured" };

  const [menu, kitchenRows, curationRows] = await Promise.all([
    supabase.rpc("get_menu"),
    supabase.rpc("get_kitchens"),
    supabase.rpc("get_curation"),
  ]);
  const { data, error } = menu;
  if (error) return { ...EMPTY, error: error.message };
  if (kitchenRows.error) return { ...EMPTY, error: kitchenRows.error.message };

  const items = (data || []).map(shape);

  /* Categories are whatever the menu actually contains, in the order the
     database asked for — rather than a hardcoded list that can drift out of
     step with the dishes. */
  const seen = new Map();
  for (const row of data || []) {
    if (!seen.has(row.category_slug)) {
      seen.set(row.category_slug, {
        id: row.category_slug,
        /* the database id, which the super admin's schedules refer to */
        key: row.category_id,
        name: row.category_name,
        icon: iconFor(row.category_name),
        sort: row.category_sort ?? 0,
        /* chosen on the admin's Categories page; null until one is */
        imageUrl: row.category_image_url ?? null,
      });
    }
  }
  const categories = [...seen.values()].sort((a, b) => a.sort - b.sort);

  const kitchens = (kitchenRows.data || []).map(shapeKitchen);

  /* { top_picks: [ids], category_order: [ids], kitchen_order: [ids] } -- only
     the kinds with a schedule live right now. A failure here is not worth
     losing the menu over: everything simply falls back to its normal order. */
  const curation = {};
  for (const row of curationRows.data || []) curation[row.kind] = row.item_ids || [];

  return { items, categories, kitchens, curation, error: null };
}
