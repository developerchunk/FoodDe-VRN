import { Link } from "react-router-dom";
import { DishPicture } from "./DishParts";
import { KitchenStatus } from "./KitchenHero";
import { LeafIcon, StarIcon } from "./Icons";

/**
 * A kitchen in the list: a square picture on the left (its own photograph, or
 * its best dish until it has one), then its name, what it cooks, where it is,
 * whether it is open, and the dishes people come to it for.
 */
export default function KitchenCard({ kitchen, dishes = [] }) {
  const cover = dishes.find((d) => d.imageUrl) ?? dishes[0];
  const known = dishes.filter((d) => d.loved).slice(0, 2);
  return (
    <Link
      to={`/restaurant/${kitchen.id}`}
      className={`k-card ${kitchen.openNow ? "" : "is-closed"}`}
    >
      <span className="k-card__pic">
        {kitchen.coverUrl ? (
          <img className="k-card__img" src={kitchen.coverUrl} alt="" loading="lazy" decoding="async" />
        ) : (
          cover && <DishPicture item={cover} className="k-card__img" />
        )}
        {kitchen.original && (
          <span className="k-card__ribbon">
            <StarIcon size={10} /> Vrindavan Original
          </span>
        )}
      </span>
      <span className="k-card__body">
        <span className="k-card__veg">
          <LeafIcon size={12} /> Pure Veg
        </span>
        <strong className="k-card__name">{kitchen.name}</strong>
        {kitchen.tagline && <span className="k-card__tagline">{kitchen.tagline}</span>}
        <span className="k-card__meta">
          {[kitchen.cuisines.slice(0, 3).join(", "), kitchen.area].filter(Boolean).join(" · ")}
        </span>
        <KitchenStatus kitchen={kitchen} short />
        {known.length > 0 && (
          <span className="k-card__known">Loved for {known.map((d) => d.name).join(", ")}</span>
        )}
      </span>
    </Link>
  );
}
