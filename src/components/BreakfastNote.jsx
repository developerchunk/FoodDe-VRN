import { Link } from "react-router-dom";
import { useBreakfast } from "../context/breakfast-context";
import { useProperty } from "../utils/property";
import { clock } from "../lib/breakfast";
import "../styles/breakfast.css";

/**
 * On the menu, for a room with breakfast scheduled this morning: where it
 * stands, and the way to it. Nothing for any other room.
 */
export default function BreakfastNote() {
  const { breakfast } = useBreakfast();
  const house = useProperty();
  if (!breakfast) return null;

  const by = house.property && house.addressId ? house.property : "Your host";

  if (breakfast.state === "open")
    return (
      <aside className="bf-note" aria-label="Breakfast">
        <div className="bf-note__text">
          <strong>Your breakfast is waiting</strong>
          <span>
            {by} has arranged breakfast for your room. Choose it before {clock(breakfast.ends_at)}.
          </span>
        </div>
        <Link to="/breakfast" className="btn btn-gold">
          Choose breakfast
        </Link>
      </aside>
    );

  if (breakfast.state === "upcoming")
    return (
      <aside className="bf-note" aria-label="Breakfast">
        <div className="bf-note__text">
          <strong>Breakfast opens at {clock(breakfast.starts_at)}</strong>
          <span>
            {by} has arranged breakfast for your room. Scan your room’s QR again between{" "}
            {clock(breakfast.starts_at)} and {clock(breakfast.ends_at)} to choose it.
          </span>
        </div>
      </aside>
    );

  if (breakfast.state === "ordered")
    return (
      <aside className="bf-note" aria-label="Breakfast">
        <div className="bf-note__text">
          <strong>Breakfast has been ordered</strong>
          <span>It will be brought to your room.</span>
        </div>
        {breakfast.order_token && (
          <Link to={`/order/${breakfast.order_token}`} className="btn btn-ghost">
            Follow your order
          </Link>
        )}
      </aside>
    );

  return null;
}
