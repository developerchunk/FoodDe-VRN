import { Link, useLocation } from "react-router-dom";
import { useCart } from "../context/cart-context";
import { rupees } from "../utils/format";
import { hasDock } from "../utils/routes";
import { ArrowIcon } from "./Icons";

export default function MobileCartBar() {
  const { bill, kitchen } = useCart();
  const { pathname } = useLocation();

  /* not on the home page either: it offers no way into ordering */
  const hiddenOn = ["/", "/cart", "/checkout", "/breakfast"];
  if (
    !bill.itemCount ||
    hiddenOn.includes(pathname) ||
    pathname.startsWith("/order") ||
    pathname.startsWith("/cart/") ||
    pathname.startsWith("/pay/") ||
    pathname.startsWith("/collect/")
  )
    return null;

  /* on the menu page it stacks above the search dock */
  return (
    <div
      className={`mobile-bar ${hasDock(pathname) ? "mobile-bar--docked" : ""}`}
    >
      <div className="mobile-bar__info">
        <strong>
          {bill.itemCount} {bill.itemCount === 1 ? "item" : "items"}
        </strong>
        <span className="rupee">
          {rupees(bill.subtotal)} + taxes
          {kitchen?.name && <span className="mobile-bar__from"> · {kitchen.name}</span>}
        </span>
      </div>
      <Link to="/cart" className="btn btn-gold mobile-bar__cta">
        View cart
        <ArrowIcon size={16} />
      </Link>
    </div>
  );
}
