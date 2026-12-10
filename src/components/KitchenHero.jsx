import { Link } from "react-router-dom";
import OfferStrip from "./OfferStrip";
import { ArrowIcon, ChevronIcon, ClockIcon, LeafIcon, StarIcon } from "./Icons";

/** "Open now · 7 am – 11 pm", or when it opens next. */
export function KitchenStatus({ kitchen, short = false }) {
  if (kitchen.openNow)
    return (
      <span className="k-status k-status--open">
        <span className="k-status__dot" aria-hidden="true" />
        Open now{!short && kitchen.hours && <span className="k-status__hours"> · {kitchen.hours}</span>}
      </span>
    );
  return (
    <span className="k-status k-status--closed">
      <ClockIcon size={12} /> Closed
      {kitchen.opensAt && <span className="k-status__hours"> · opens {kitchen.opensAt}</span>}
    </span>
  );
}

/** The two marks a kitchen can carry: every one is pure veg; some are originals. */
export function KitchenTags({ kitchen }) {
  return (
    <p className="k-tags">
      <span className="k-tag k-tag--veg">
        <LeafIcon size={13} /> Pure Veg
      </span>
      {kitchen.original && (
        <span className="k-tag k-tag--original">
          <StarIcon size={11} /> Vrindavan Original
        </span>
      )}
    </p>
  );
}

/**
 * The top of a kitchen's page: a floating profile card over a band of its
 * photograph, the way food apps open a restaurant. "About" opens the full
 * profile (KitchenAbout).
 */
export default function KitchenHero({ kitchen, offers, onAbout }) {
  return (
    <section className="k-hero" aria-label="Kitchen">
      <div className="k-hero__band">
        {kitchen?.coverUrl && <img className="k-hero__cover" src={kitchen.coverUrl} alt="" />}
        <Link to="/menu" className="k-hero__back">
          <ArrowIcon size={15} /> All kitchens
        </Link>
      </div>

      <div className="k-hero__card card">
        {kitchen ? (
          <>
            <KitchenTags kitchen={kitchen} />
            <h1 className="k-hero__name">{kitchen.name}</h1>
            {kitchen.tagline && <p className="k-hero__tagline">{kitchen.tagline}</p>}
            <p className="k-hero__meta">
              {[kitchen.cuisines.slice(0, 3).join(", "), kitchen.area].filter(Boolean).join(" · ")}
            </p>
            <div className="k-hero__row">
              <KitchenStatus kitchen={kitchen} />
              <button type="button" className="k-hero__about" onClick={onAbout}>
                About kitchen <ChevronIcon size={14} />
              </button>
            </div>
            {offers?.length > 0 && (
              <div className="k-hero__offers">
                <OfferStrip offers={offers} compact />
              </div>
            )}
          </>
        ) : (
          <div className="k-hero__skeleton" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        )}
      </div>
    </section>
  );
}
