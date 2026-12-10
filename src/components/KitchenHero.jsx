import { Link } from "react-router-dom";
import OfferStrip from "./OfferStrip";
import { ArrowIcon, ChevronIcon, ClockIcon, LeafIcon, MapPinIcon, StarIcon } from "./Icons";

/** Opens the restaurant in the phone's maps app (or Google Maps). */
export function MapLink({ kitchen, className = "" }) {
  if (!kitchen?.mapUrl) return null;
  return (
    <a className={`map-link ${className}`} href={kitchen.mapUrl} target="_blank" rel="noopener noreferrer">
      <MapPinIcon size={15} /> View on map
    </a>
  );
}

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
    <section className="k-hero" aria-label="Restaurant">
      <div className="k-hero__band">
        {kitchen?.coverUrl && <img className="k-hero__cover" src={kitchen.coverUrl} alt="" />}
        <Link to="/menu" className="k-hero__back">
          <ArrowIcon size={15} /> All restaurants
        </Link>
      </div>

      <div className="k-hero__card card">
        {kitchen ? (
          <>
            <div className="k-hero__info">
              <KitchenTags kitchen={kitchen} />
              <h1 className="k-hero__name">{kitchen.name}</h1>
              {kitchen.tagline && <p className="k-hero__tagline">{kitchen.tagline}</p>}
              <p className="k-hero__meta">
                {[kitchen.cuisines.slice(0, 3).join(", "), kitchen.area].filter(Boolean).join(" · ")}
              </p>
              <div className="k-hero__row">
                <KitchenStatus kitchen={kitchen} />
                <span className="k-hero__actions">
                  <MapLink kitchen={kitchen} />
                  <button type="button" className="k-hero__about" onClick={onAbout}>
                    About restaurant <ChevronIcon size={14} />
                  </button>
                </span>
              </div>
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
