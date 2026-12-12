import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMenu } from "../hooks/useMenu";
import { useCoupons } from "../hooks/useCoupons";
import KitchenCard from "../components/KitchenCard";
import MenuItemCard from "../components/MenuItemCard";
import OfferStrip from "../components/OfferStrip";
import TopPicks from "../components/TopPicks";
import BreakfastNote from "../components/BreakfastNote";
import { DishPicture } from "../components/DishParts";
import { ArrowIcon, Cloche, SearchIcon, StarIcon } from "../components/Icons";
import { matches, orderCategories, orderKitchens, topPicks } from "../lib/curation";
import { track } from "../lib/track";

/* How many of one kitchen's dishes a search shows before "See all". */
const PER_KITCHEN = 4;

/**
 * The front of ordering, at /menu: Vrindavan's chosen kitchens.
 *
 * Search finds kitchens and dishes together. "What's on your mind?" picks a
 * kind of dish and shows it from every kitchen that makes it -- several
 * kitchens make the same dishes, and this is how a guest compares them. Then
 * the offers, the top picks and the kitchens themselves. What leads each row
 * is the super admin's schedule (lib/curation).
 */
export default function DiscoverPage() {
  const { items, categories: adminOrder, kitchens, curation, loading, error } = useMenu();
  const offers = useCoupons();
  const [params, setParams] = useSearchParams();
  const dishType = params.get("dish");
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState(null);

  /* Schedules and opening hours change while the page is open. */
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const categories = useMemo(
    () => orderCategories(adminOrder, items, curation, now),
    [adminOrder, items, curation, now],
  );
  const ordered = useMemo(() => orderKitchens(kitchens, curation), [kitchens, curation]);
  const picks = useMemo(() => topPicks(items, curation, { limit: 10 }), [items, curation]);

  /* Every kitchen's dishes, for its card and for grouping results. */
  const byKitchen = useMemo(() => {
    const map = new Map();
    for (const item of items) {
      if (!map.has(item.kitchenId)) map.set(item.kitchenId, []);
      map.get(item.kitchenId).push(item);
    }
    return map;
  }, [items]);

  /* The cuisines kitchens list, most common first, as filter chips. */
  const cuisines = useMemo(() => {
    const count = new Map();
    for (const k of kitchens) for (const c of k.cuisines) count.set(c, (count.get(c) || 0) + 1);
    return [...count.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 6)
      .map(([c]) => c);
  }, [kitchens]);

  /* A category's picture: its own, or one of its dishes'. */
  const cover = useMemo(() => {
    const map = {};
    for (const item of items) {
      if (!map[item.cat] || (!map[item.cat].imageUrl && item.imageUrl)) map[item.cat] = item;
    }
    return map;
  }, [items]);

  const q = query.trim().toLowerCase();
  const activeType = categories.find((c) => c.id === dishType) ?? null;

  /* Searching, or a kind of dish picked: dishes grouped under their kitchen,
     in the kitchen list's order. */
  const results = useMemo(() => {
    if (!q && !activeType) return null;
    const dishOk = (d) =>
      activeType
        ? d.cat === activeType.id
        : matches(q, d.name, d.desc, d.ingredients, d.categoryName);
    const groups = ordered
      .map((k) => ({
        kitchen: k,
        dishes: (byKitchen.get(k.id) || [])
          .filter(dishOk)
          .sort((a, b) => b.availableNow - a.availableNow || b.loved - a.loved),
      }))
      .filter((g) => g.dishes.length);
    const kitchenHits = q
      ? ordered.filter((k) => matches(q, k.name, k.tagline, k.cuisines, k.area))
      : [];
    return { groups, kitchenHits };
  }, [q, activeType, ordered, byKitchen]);

  const shownKitchens = ordered.filter((k) => {
    if (chip === "open") return k.openNow;
    if (chip === "original") return k.original;
    if (chip) return k.cuisines.includes(chip);
    return true;
  });

  /* What guests look for, and whether we had it -- as on the kitchen page. */
  const searched = q.slice(0, 40);
  const found = results ? results.groups.length + results.kitchenHits.length : 0;
  useEffect(() => {
    if (searched.length < 2) return undefined;
    const t = setTimeout(() => track("menu_search", { q: searched, results: found }), 1500);
    return () => clearTimeout(t);
  }, [searched, found]);

  const pickType = (id) => {
    setQuery("");
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id && id !== dishType) next.set("dish", id);
        else next.delete("dish");
        return next;
      },
      { replace: Boolean(dishType) },
    );
  };

  return (
    <main className="disc" id="main">
      <div className="disc-search">
        <div className="wrap">
          <label className="search disc-search__box">
            <SearchIcon size={20} />
            <input
              className="search__input"
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (dishType && e.target.value) pickType(null);
              }}
              placeholder="Search for a dish or a restaurant"
              aria-label="Search dishes and restaurants"
            />
            {query && (
              <button type="button" className="search__clear" onClick={() => setQuery("")} aria-label="Clear search">
                ✕
              </button>
            )}
          </label>
        </div>
      </div>

      <div className="wrap disc__body">
        <BreakfastNote />
        {loading ? (
          <div className="empty-state card">
            <span className="spinner spinner--dark" aria-hidden="true" />
            <h3>Finding Vrindavan’s restaurants…</h3>
          </div>
        ) : error ? (
          <div className="empty-state card">
            <Cloche size={44} />
            <h3>The restaurants could not be loaded</h3>
            <p className="muted">Please try again in a moment.</p>
            <button type="button" className="btn btn-ghost" onClick={() => window.location.reload()}>
              Try again
            </button>
          </div>
        ) : !kitchens.length ? (
          <div className="empty-state card">
            <Cloche size={44} />
            <h3>No restaurants are taking orders just now</h3>
            <p className="muted">Please check back shortly.</p>
          </div>
        ) : (
          <>
            {!q && categories.length > 1 && (
              <section className="types" aria-labelledby="types-title">
                <h2 id="types-title" className="disc-title">
                  What’s on your mind?
                </h2>
                <ul className="types__row">
                  {categories.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className={`type ${dishType === c.id ? "is-on" : ""}`}
                        aria-pressed={dishType === c.id}
                        onClick={() => pickType(c.id)}
                      >
                        <span className="type__pic">
                          {c.imageUrl ? (
                            <img className="type__img" src={c.imageUrl} alt="" loading="lazy" decoding="async" />
                          ) : (
                            cover[c.id] && <DishPicture item={cover[c.id]} className="type__img" />
                          )}
                        </span>
                        <span className="type__name">{c.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {results ? (
              <Results
                query={q}
                type={activeType}
                results={results}
                byKitchen={byKitchen}
                onClear={() => (activeType ? pickType(null) : setQuery(""))}
              />
            ) : (
              <>
                {offers.length > 0 && (
                  <section className="disc-offers" aria-label="Offers">
                    <OfferStrip offers={offers} />
                  </section>
                )}

                <TopPicks title="Top picks" items={picks} showKitchen />

                <section className="kitchens" aria-labelledby="kitchens-title">
                  <div className="kitchens__head">
                    <h2 id="kitchens-title" className="disc-title">
                      {kitchens.length} {kitchens.length === 1 ? "restaurant" : "restaurants"} to explore
                    </h2>
                    <p className="kitchens__sub">
                      Chosen for hygiene, food quality and taste — Vrindavan’s best, and its originals.
                    </p>
                  </div>

                  <div className="filters__chips kitchens__chips" role="group" aria-label="Filter restaurants">
                    <Chip id="open" chip={chip} onChip={setChip}>
                      Open now
                    </Chip>
                    {kitchens.some((k) => k.original) && (
                      <Chip id="original" chip={chip} onChip={setChip}>
                        <StarIcon size={13} /> Vrindavan Originals
                      </Chip>
                    )}
                    {cuisines.map((c) => (
                      <Chip key={c} id={c} chip={chip} onChip={setChip}>
                        {c}
                      </Chip>
                    ))}
                  </div>

                  {shownKitchens.length ? (
                    <div className="kitchens__list">
                      {shownKitchens.map((k) => (
                        <KitchenCard key={k.id} kitchen={k} dishes={byKitchen.get(k.id)} />
                      ))}
                    </div>
                  ) : (
                    <div className="empty-state card">
                      <h3>No restaurants match</h3>
                      <button type="button" className="btn btn-ghost" onClick={() => setChip(null)}>
                        Show all restaurants
                      </button>
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}

function Chip({ id, chip, onChip, children }) {
  const on = chip === id;
  return (
    <button
      type="button"
      className={`chip ${on ? "is-on" : ""}`}
      aria-pressed={on}
      onClick={() => onChip(on ? null : id)}
    >
      {children}
    </button>
  );
}

/** Search results and the dish-type view: kitchens, then dishes by kitchen. */
function Results({ query, type, results, byKitchen, onClear }) {
  const { groups, kitchenHits } = results;
  const nothing = !groups.length && !kitchenHits.length;
  return (
    <section className="results" aria-live="polite">
      <header className="results__head">
        <h2 className="disc-title">
          {type
            ? `${type.name} from ${groups.length} ${groups.length === 1 ? "restaurant" : "restaurants"}`
            : `Results for “${query}”`}
        </h2>
        <button type="button" className="linkish" onClick={onClear}>
          Clear
        </button>
      </header>

      {nothing && (
        <div className="empty-state card">
          <Cloche size={40} />
          <h3>Nothing matches “{query}”</h3>
          <p className="muted">Try a dish like thali, dosa or lassi.</p>
        </div>
      )}

      {kitchenHits.length > 0 && (
        <div className="results__block">
          <h3 className="results__label">Restaurants</h3>
          <div className="kitchens__list">
            {kitchenHits.map((k) => (
              <KitchenCard key={k.id} kitchen={k} dishes={byKitchen.get(k.id)} />
            ))}
          </div>
        </div>
      )}

      {groups.length > 0 && (
        <div className="results__block">
          {!type && <h3 className="results__label">Dishes</h3>}
          {groups.map(({ kitchen, dishes }) => (
            <div key={kitchen.id} className="by-kitchen">
              <Link to={`/restaurant/${kitchen.id}`} className="by-kitchen__head">
                <span>
                  <strong>{kitchen.name}</strong>
                  <small>
                    {kitchen.openNow ? "Open now" : "Closed now"}
                    {kitchen.area && ` · ${kitchen.area}`}
                  </small>
                </span>
                <span className="by-kitchen__go">
                  {dishes.length > PER_KITCHEN ? `See all ${dishes.length}` : "View restaurant"}
                  <ArrowIcon size={14} />
                </span>
              </Link>
              <div className="dish-grid">
                {dishes.slice(0, PER_KITCHEN).map((item) => (
                  <MenuItemCard key={item.id} item={item} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
