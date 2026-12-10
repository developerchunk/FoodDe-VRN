import { rupees } from "../utils/format";

/**
 * The offers on right now, as small cards scrolled sideways. They come from
 * the coupons the super admin has switched on (get_coupons), so there is never
 * an offer here that the checkout would refuse. What each is worth stays with
 * the database; the card says what the coupon's own label says.
 */
export default function OfferStrip({ offers, compact = false }) {
  if (!offers?.length) return null;
  return (
    <ul className={`offers ${compact ? "offers--compact" : ""}`} aria-label="Offers">
      {offers.map((o) => (
        <li key={o.code} className="offer">
          <span className="offer__badge" aria-hidden="true">
            %
          </span>
          <span className="offer__text">
            <strong>{o.label || `Use ${o.code}`}</strong>
            <small>
              Use <b>{o.code}</b>
              {o.min_order_paise > 0 && <> · above {rupees(o.min_order_paise)}</>}
            </small>
          </span>
        </li>
      ))}
    </ul>
  );
}
