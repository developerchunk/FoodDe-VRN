import { useState } from "react";
import { Link } from "react-router-dom";
import DishSheet from "./DishSheet";
import { AddControl, DishPicture } from "./DishParts";
import { StarIcon } from "./Icons";
import { rupees } from "../utils/format";

/**
 * A row of large dish cards, scrolled sideways: the picture with its name and
 * price painted on, and Add on the lower edge. On the kitchen list each card
 * also says which kitchen cooks it, and links there.
 */
function PickCard({ item, showKitchen }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="pick">
      <div
        className="pick__media"
        onClick={(e) => {
          if (!e.target.closest(".pick__add")) setOpen(true);
        }}
      >
        <DishPicture item={item} className="pick__img" />
        <span className="pick__shade" aria-hidden="true" />
        {item.loved && (
          <span className="pick__flag">
            <StarIcon size={10} /> Bestseller
          </span>
        )}
        <span className="pick__over">
          <button type="button" className="pick__name" onClick={() => setOpen(true)}>
            <span className="veg-mark veg-mark--light" aria-hidden="true" />
            {item.name}
          </button>
          <strong className="pick__price rupee">{rupees(item.pricePaise)}</strong>
        </span>
        <span className="pick__add">
          <AddControl item={item} size="sm" />
        </span>
      </div>
      {showKitchen && (
        <Link to={`/restaurant/${item.kitchenId}`} className="pick__kitchen">
          {item.kitchenName}
        </Link>
      )}
      {open && <DishSheet item={item} onClose={() => setOpen(false)} />}
    </li>
  );
}

export default function TopPicks({ title, items, showKitchen = false }) {
  if (!items.length) return null;
  return (
    <section className="picks" aria-labelledby="picks-title">
      <h2 id="picks-title" className="disc-title">
        {title}
      </h2>
      <ul className="picks__row">
        {items.map((item) => (
          <PickCard key={item.id} item={item} showKitchen={showKitchen} />
        ))}
      </ul>
    </section>
  );
}
