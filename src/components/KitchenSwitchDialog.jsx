import { useEffect, useRef } from "react";
import { useCart } from "../context/cart-context";

/**
 * Asked when a guest adds a dish from a kitchen other than the one already in
 * their cart. One order comes from one kitchen, so it is one or the other:
 * go back and keep the cart, or empty it and start again with this dish.
 */
export default function KitchenSwitchDialog() {
  const { pendingSwitch, kitchen, confirmSwitch, cancelSwitch } = useCart();
  const keepRef = useRef(null);
  const open = Boolean(pendingSwitch && kitchen);

  useEffect(() => {
    if (!open) return undefined;
    const { style } = document.body;
    const prev = style.overflow;
    style.overflow = "hidden";
    const onKey = (e) => e.key === "Escape" && cancelSwitch();
    window.addEventListener("keydown", onKey);
    /* the safe choice has the focus */
    keepRef.current?.focus();
    return () => {
      style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, cancelSwitch]);

  if (!open) return null;

  return (
    <div className="switch" role="alertdialog" aria-modal="true" aria-labelledby="switch-title" aria-describedby="switch-text">
      {/* a tap outside is the same as Go back; the keyboard has Escape */}
      <div className="switch__scrim" onClick={cancelSwitch} aria-hidden="true" />
      <div className="switch__panel">
        <h2 id="switch-title" className="switch__title">
          Start a new cart?
        </h2>
        <p id="switch-text" className="switch__text">
          Your cart has dishes from <strong>{kitchen.name}</strong>. We take one restaurant
          per order, so adding this clears your cart.
        </p>
        <div className="switch__actions">
          <button type="button" className="btn btn-ghost" onClick={cancelSwitch} ref={keepRef}>
            Go back
          </button>
          <button type="button" className="btn btn-gold" onClick={confirmSwitch}>
            Start new cart
          </button>
        </div>
      </div>
    </div>
  );
}
