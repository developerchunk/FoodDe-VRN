import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMenu } from "../hooks/useMenu";
import { useCoupons } from "../hooks/useCoupons";
import { useCart } from "../context/cart-context";
import FilterBar from "../components/FilterBar";
import CategoryRail from "../components/CategoryRail";
import CategoryStrip from "../components/CategoryStrip";
import CategorySheet from "../components/CategorySheet";
import MobileDock from "../components/MobileDock";
import MenuItemCard from "../components/MenuItemCard";
import CartPanel from "../components/CartPanel";
import StayCard from "../components/StayCard";
import KitchenHero from "../components/KitchenHero";
import KitchenAbout from "../components/KitchenAbout";
import TopPicks from "../components/TopPicks";
import { Cloche } from "../components/Icons";
import { useHideOnScroll } from "../hooks/useHideOnScroll";
import { orderCategories, topPicks } from "../lib/curation";
import { track } from "../lib/track";

/* Below this the category rail is gone and the filter bar hides on the way
   down; must match the 1000px breakpoint in menu.css. */
const PHONE = "(max-width: 999px)";

/**
 * One kitchen: its profile card, its offers, its top picks, then its menu by
 * category. A cart holds one kitchen's dishes (see CartProvider), so this page
 * is where ordering happens.
 */
export default function KitchenPage() {
  const { id } = useParams();
  const {
    items: everything,
    categories: adminOrder,
    kitchens,
    curation,
    loading,
    error,
  } = useMenu();
  const offers = useCoupons();
  const { bill } = useCart();
  const [aboutOpen, setAboutOpen] = useState(false);
  const kitchen = kitchens.find((k) => k.id === id) ?? null;
  const items = useMemo(
    () => everything.filter((i) => i.kitchenId === id),
    [everything, id],
  );
  const [query, setQuery] = useState("");
  const [quick, setQuick] = useState(null);
  const [sort, setSort] = useState("default");
  const [activeCat, setActiveCat] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  /* The part of the day changes while the page is open; re-ask each minute. */
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  /* the super admin's schedule leads when one is live; otherwise what suits
     this hour comes first. Only this kitchen's categories are listed. */
  const categories = useMemo(() => {
    const own = new Set(items.map((i) => i.cat));
    return orderCategories(
      adminOrder.filter((c) => own.has(c.id)),
      items,
      curation,
      now,
    );
  }, [adminOrder, items, curation, now]);

  const picks = useMemo(
    () => topPicks(everything, curation, { kitchenId: id, limit: 8 }),
    [everything, curation, id],
  );

  const sectionRefs = useRef({});
  const railRef = useRef(null);
  const listTopRef = useRef(null);
  const firstPass = useRef(true);
  /* the restaurant's card sits above the bar, so it hides only once the
     dishes below it have scrolled up under the header */
  const railAway = useHideOnScroll({ content: listTopRef });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = items.filter((item) => {
      if (quick === "under150" && item.pricePaise >= 15000) return false;
      if (quick === "sattvic" && !item.sattvic) return false;
      if (quick === "bestseller" && !item.loved) return false;
      if (quick === "spicy" && !item.spicy) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.desc.toLowerCase().includes(q) ||
        (item.ingredients || "").toLowerCase().includes(q)
      );
    });

    if (sort === "low")
      list = [...list].sort((a, b) => a.pricePaise - b.pricePaise);
    if (sort === "high")
      list = [...list].sort((a, b) => b.pricePaise - a.pricePaise);
    if (sort === "name")
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    /* Dishes that can be ordered right now come first; the sort is stable, so
       each group keeps the order chosen above. */
    return [...list].sort((a, b) => b.availableNow - a.availableNow);
  }, [items, query, quick, sort]);

  const counts = useMemo(() => {
    const map = {};
    for (const item of filtered) map[item.cat] = (map[item.cat] || 0) + 1;
    return map;
  }, [filtered]);

  /* What guests look for, and whether the menu had it: counted once the
     typing settles, trimmed, and only how many dishes matched goes with it. */
  const searched = query.trim().toLowerCase().slice(0, 40);
  const matches = filtered.length;
  useEffect(() => {
    if (searched.length < 2) return undefined;
    const t = setTimeout(() => track("menu_search", { q: searched, results: matches }), 1500);
    return () => clearTimeout(t);
  }, [searched, matches]);

  const visibleCats = categories.filter((c) => (counts[c.id] || 0) > 0);

  /* The dish that pictures each category in the phone strip: its first one
     with a photograph, or simply its first. */
  const cover = useMemo(() => {
    const map = {};
    for (const item of items) {
      if (!map[item.cat] || (!map[item.cat].imageUrl && item.imageUrl))
        map[item.cat] = item;
    }
    return map;
  }, [items]);

  /* Until the reader scrolls or picks one, the highlighted category is simply
     the first that has dishes — derived, so the menu loading does not have to
     trigger an extra render just to choose it. */
  const currentCat = activeCat ?? visibleCats[0]?.id ?? null;

  /* clear the sticky header and the sticky filter rail beneath it */
  const stickyOffset = () =>
    (document.querySelector(".site-header")?.offsetHeight ?? 0) +
    (railRef.current?.offsetHeight ?? 0) +
    16;

  /* Highlight the category whose section is currently under the header. */
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const shown = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (shown[0]) setActiveCat(shown[0].target.dataset.cat);
      },
      { rootMargin: `-${stickyOffset()}px 0px -60% 0px`, threshold: 0 },
    );
    Object.values(sectionRefs.current).forEach(
      (el) => el && observer.observe(el),
    );
    return () => observer.disconnect();
  }, [visibleCats.length]);

  const scrollTo = (el) => {
    if (!el) return;
    let top = el.getBoundingClientRect().top + window.scrollY - stickyOffset();
    /* On a phone the filter bar hides while the page moves down, so a section
       further down lands under the header alone, not under the bar too. */
    if (top > window.scrollY && window.matchMedia(PHONE).matches)
      top += railRef.current?.offsetHeight ?? 0;
    window.scrollTo({ top, behavior: "smooth" });
  };

  /* Searching or filtering from the bottom dock changes what is on screen far
     above the thumb — bring the results back up to the reader. */
  useEffect(() => {
    if (firstPass.current) {
      firstPass.current = false;
      return;
    }
    const el = listTopRef.current;
    if (!el) return;
    const top =
      el.getBoundingClientRect().top + window.scrollY - stickyOffset();
    if (window.scrollY > top) window.scrollTo({ top, behavior: "smooth" });
  }, [query, quick, sort]);

  const clearAll = () => {
    setQuery("");
    setQuick(null);
  };

  if (!loading && !error && !kitchen) {
    return (
      <main className="wrap page page--narrow" id="main">
        <div className="empty-state card empty-state--page">
          <Cloche size={42} />
          <h1 className="section-title">This restaurant is not taking orders</h1>
          <p className="muted">It may be closed for the day. The others are a tap away.</p>
          <Link to="/menu" className="btn btn-primary">
            See all restaurants
          </Link>
        </div>
      </main>
    );
  }

  const browsing = !query.trim() && !quick;

  return (
    <>
      <div className="wrap">
        <KitchenHero kitchen={kitchen} offers={offers} onAbout={() => setAboutOpen(true)} />
      </div>

      {/* travels with the reader: search and filters stay reachable at any
          scroll depth (on phones search lives in the bottom dock instead, and
          the bar steps aside while scrolling down and returns on the way up) */}
      <div
        className={`filter-rail ${railAway ? "filter-rail--away" : ""}`}
        ref={railRef}
      >
        <div className="wrap">
          <CategoryStrip
            categories={visibleCats}
            cover={cover}
            active={currentCat}
            onSelect={(id) => {
              setActiveCat(id);
              scrollTo(sectionRefs.current[id]);
            }}
          />
          <FilterBar
            query={query}
            onQuery={setQuery}
            quick={quick}
            onQuick={setQuick}
            sort={sort}
            onSort={setSort}
            resultCount={filtered.length}
            placeholder={kitchen ? `Search in ${kitchen.name}` : undefined}
          />
        </div>
      </div>

      <div className="wrap menu-layout">
        <div className="menu-layout__rail">
          <CategoryRail
            categories={categories}
            active={currentCat}
            counts={counts}
            onSelect={(id) => {
              setActiveCat(id);
              scrollTo(sectionRefs.current[id]);
            }}
          />
        </div>

        <main className="menu-layout__main" id="main" ref={listTopRef}>
          {loading ? (
            <div className="empty-state card">
              <span className="spinner spinner--dark" aria-hidden="true" />
              <h3>Loading the menu…</h3>
            </div>
          ) : error ? (
            <div className="empty-state card">
              <Cloche size={44} />
              <h3>The menu could not be loaded</h3>
              <p className="muted">Please try again in a moment.</p>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => window.location.reload()}
              >
                Try again
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="empty-state card">
              <Cloche size={44} />
              <h3>Nothing on this menu just yet</h3>
              <p className="muted">Please check back shortly.</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="empty-state card">
              <Cloche size={44} />
              <h3>No dishes match</h3>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={clearAll}
              >
                Clear filters
              </button>
            </div>
          ) : (
            <>
            {browsing && picks.length > 1 && (
              <TopPicks title="Top picks" items={picks} />
            )}
            {visibleCats.map((cat) => (
              <section
                key={cat.id}
                className="menu-section"
                data-cat={cat.id}
                ref={(el) => (sectionRefs.current[cat.id] = el)}
                aria-labelledby={`cat-${cat.id}`}
              >
                <header className="menu-section__head">
                  <h2 id={`cat-${cat.id}`} className="menu-section__title">
                    {cat.name}
                  </h2>
                  <span className="menu-section__count">{counts[cat.id]}</span>
                </header>

                <div className="dish-grid">
                  {filtered
                    .filter((i) => i.cat === cat.id)
                    .map((item) => (
                      <MenuItemCard key={item.id} item={item} />
                    ))}
                </div>
              </section>
            ))}
            </>
          )}
        </main>

        <aside className="menu-layout__side" aria-label="Your order">
          {/* once there is an order, the cart gets the whole column */}
          {bill.itemCount === 0 && <StayCard />}
          <CartPanel />
        </aside>
      </div>

      <MobileDock
        query={query}
        onQuery={setQuery}
        onOpenMenu={() => setSheetOpen(true)}
        placeholder={kitchen ? `Search in ${kitchen.name}` : undefined}
      />

      <KitchenAbout
        kitchen={kitchen}
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
      />

      <CategorySheet
        open={sheetOpen}
        categories={categories}
        counts={counts}
        active={currentCat}
        onClose={() => setSheetOpen(false)}
        onSelect={(id) => {
          setActiveCat(id);
          scrollTo(sectionRefs.current[id]);
        }}
      />
    </>
  );
}
