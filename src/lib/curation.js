import { floatForNow } from "./dayparts";

/**
 * What leads each list, as the super admin scheduled it (get_curation, 0035).
 *
 * A schedule names some ids in order; those come first and everything it does
 * not name follows in the list's normal order. With no schedule live, each
 * list keeps its own default: categories float by the time of day, kitchens
 * keep the admin's order, and top picks are the most-loved dishes.
 */

/** `list` with the items whose key is in `ids` first, in that order. */
export function leadWith(list, ids, keyOf) {
  if (!ids?.length) return list;
  const rank = new Map(ids.map((id, i) => [id, i]));
  const named = list.filter((x) => rank.has(keyOf(x)));
  named.sort((a, b) => rank.get(keyOf(a)) - rank.get(keyOf(b)));
  return [...named, ...list.filter((x) => !rank.has(keyOf(x)))];
}

export function orderCategories(categories, items, curation, now) {
  const ids = curation?.category_order;
  return ids?.length
    ? leadWith(categories, ids, (c) => c.key)
    : floatForNow(categories, items, now);
}

/** Scheduled kitchens first; then, either way, open kitchens before closed. */
export function orderKitchens(kitchens, curation) {
  const ordered = leadWith(kitchens, curation?.kitchen_order, (k) => k.id);
  return [...ordered].sort((a, b) => b.openNow - a.openNow);
}

/**
 * The "Top picks" row: the scheduled dishes that can be ordered now, or, with
 * none scheduled, the most-loved ones -- taken a kitchen at a time, so one
 * kitchen with many favourites does not fill the whole row.
 */
export function topPicks(items, curation, { kitchenId, limit = 10 } = {}) {
  const pool = items.filter(
    (i) => i.availableNow && (!kitchenId || i.kitchenId === kitchenId),
  );
  const ids = curation?.top_picks;
  if (ids?.length) {
    const byId = new Map(pool.map((i) => [i.id, i]));
    const picked = ids.map((id) => byId.get(id)).filter(Boolean);
    /* on a kitchen page a schedule may name none of its dishes; its own
       favourites stand in then */
    if (picked.length >= (kitchenId ? 2 : 1)) return picked.slice(0, limit);
  }

  const loved = pool.filter((i) => i.loved);
  const queues = new Map();
  for (const dish of loved) {
    if (!queues.has(dish.kitchenId)) queues.set(dish.kitchenId, []);
    queues.get(dish.kitchenId).push(dish);
  }
  const out = [];
  while (out.length < limit && [...queues.values()].some((q) => q.length)) {
    for (const q of queues.values()) if (q.length && out.length < limit) out.push(q.shift());
  }
  return out;
}

/** The first thing a search box matches against, lower-cased once. */
export const matches = (q, ...fields) =>
  fields.some((f) => (Array.isArray(f) ? f.join(" ") : f || "").toLowerCase().includes(q));
