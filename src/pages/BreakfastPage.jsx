import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useBreakfast } from "../context/breakfast-context";
import { useProperty } from "../utils/property";
import { useAuth } from "../hooks/useAuth";
import { profileOf } from "../lib/profile";
import { clock, placeBreakfastOrder } from "../lib/breakfast";
import { formatPhone } from "../utils/format";
import QtyStepper from "../components/QtyStepper";
import { ArrowIcon, Cloche } from "../components/Icons";
import { track } from "../lib/track";
import "../styles/breakfast.css";

/* The same saved details the checkout fills its form from. */
const PROFILE_KEY = "brajrasoi.profile.v1";
const savedDetails = () => {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY));
    return { name: p?.name ?? "", phone: p?.phone ?? "" };
  } catch {
    return { name: "", phone: "" };
  }
};

function Notice({ title, children, actions }) {
  return (
    <main className="wrap page page--narrow" id="main">
      <div className="empty-state card empty-state--page">
        <Cloche size={42} />
        <h1 className="section-title">{title}</h1>
        {children}
        <div className="empty-state__actions">{actions}</div>
      </div>
    </main>
  );
}

const BrowseMenu = ({ primary }) => (
  <Link to="/menu" className={`btn ${primary ? "btn-primary" : "btn-ghost"}`}>
    Browse the full menu
  </Link>
);

/** What a combo is made of: "Poha · 2 × Masala Chai". */
const contents = (combo) =>
  combo.items.map((i) => (i.qty > 1 ? `${i.qty} × ${i.name}` : i.name)).join(" · ");

function ComboCard({ combo, qty, canAdd, onAdd, onRemove }) {
  const picture = combo.items.find((i) => i.image_url)?.image_url;
  return (
    <li className={`bf-combo card ${combo.available ? "" : "is-off"}`}>
      <div className="bf-combo__art" aria-hidden="true">
        {picture ? (
          <img src={picture} alt="" width="480" height="480" loading="lazy" decoding="async" />
        ) : (
          <Cloche size={34} />
        )}
      </div>
      <div className="bf-combo__body">
        <h3 className="bf-combo__name">
          <span className="veg-mark" aria-hidden="true" /> {combo.name}
        </h3>
        <p className="bf-combo__items">{contents(combo)}</p>
        {combo.description && <p className="bf-combo__desc">{combo.description}</p>}
      </div>
      <div className="bf-combo__pick">
        {!combo.available ? (
          <span className="dish__closed">Unavailable</span>
        ) : qty > 0 ? (
          <QtyStepper
            qty={qty}
            label={combo.name}
            onAdd={() => canAdd && onAdd()}
            onRemove={onRemove}
          />
        ) : (
          <button type="button" className="dish__add" onClick={onAdd} disabled={!canAdd}>
            Add
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * The breakfast an accommodation partner has scheduled for this room, at
 * /breakfast. A guest who scans the room's QR in the breakfast hours lands
 * here: one breakfast per guest, all from one restaurant, nothing to pay and
 * no amount shown anywhere. The full menu stays one tap away.
 */
export default function BreakfastPage() {
  const house = useProperty();
  const { code, breakfast, loading, refresh } = useBreakfast();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [kitchenId, setKitchenId] = useState(null);
  const [picks, setPicks] = useState({});
  const [form, setForm] = useState(savedDetails);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);

  /* A signed-up guest's saved name and number fill what is still empty. */
  const [seededFor, setSeededFor] = useState(null);
  if (user && !user.is_anonymous && seededFor !== user.id) {
    setSeededFor(user.id);
    const p = profileOf(user);
    setForm((f) => ({ name: f.name || p.name, phone: f.phone || p.phone }));
  }

  const open = breakfast?.state === "open";
  const combos = useMemo(() => (open ? breakfast.combos : []), [open, breakfast]);

  /* The restaurants offering breakfast at this room's price, in list order. */
  const kitchens = useMemo(() => {
    const seen = new Map();
    for (const c of combos) {
      if (!seen.has(c.kitchen_id)) seen.set(c.kitchen_id, { id: c.kitchen_id, name: c.kitchen_name, on: false });
      if (c.available) seen.get(c.kitchen_id).on = true;
    }
    return [...seen.values()];
  }, [combos]);

  /* Start on the first restaurant that can cook right now. */
  const activeKitchen =
    kitchens.find((k) => k.id === kitchenId) ?? kitchens.find((k) => k.on) ?? kitchens[0] ?? null;
  const shown = combos.filter((c) => c.kitchen_id === activeKitchen?.id);

  const guests = breakfast?.guests ?? 0;
  const chosen = shown.reduce((n, c) => n + (c.available ? picks[c.id] || 0 : 0), 0);
  const left = guests - chosen;

  const switchKitchen = (id) => {
    if (id === activeKitchen?.id) return;
    setKitchenId(id);
    setPicks({});
    setFailure(null);
  };

  const change = (id, by) => {
    setFailure(null);
    setPicks((p) => {
      const next = Math.max(0, (p[id] || 0) + by);
      return { ...p, [id]: next };
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    const name = form.name.trim();
    const phone = form.phone.replace(/\D/g, "");
    const errs = {};
    if (name.length < 3) errs.name = "Enter your full name";
    if (phone.length !== 10) errs.phone = "Enter the 10-digit number";
    else if (!/^[6-9]/.test(phone)) errs.phone = "Indian mobile numbers start with 6, 7, 8 or 9";
    setErrors(errs);
    if (Object.keys(errs).length || !chosen) return;

    setBusy(true);
    setFailure(null);
    try {
      const order = await placeBreakfastOrder({
        code,
        picks: shown
          .filter((c) => c.available && picks[c.id] > 0)
          .map((c) => ({ id: c.id, qty: picks[c.id] })),
        guest: { name, phone },
        note: note.trim(),
      });
      try {
        const held = JSON.parse(localStorage.getItem(PROFILE_KEY)) ?? {};
        localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...held, name, phone }));
      } catch {
        /* private mode: the details are simply asked for again next time */
      }
      /* an order like any other in the activity numbers, marked as breakfast */
      track("order_placed", { breakfast: true });
      refresh();
      navigate(`/order/${order.receipt_token}`, { replace: true });
    } catch (err) {
      setFailure(err.message);
      /* whatever changed -- a dish switched off, someone else ordered -- show it */
      refresh();
      setBusy(false);
    }
  };

  if (!code) {
    return (
      <Notice title="Scan your room's QR code" actions={<BrowseMenu primary />}>
        <p className="muted">
          Breakfast is shown for the room it was arranged for. Scan the QR code in your room to
          see it.
        </p>
      </Notice>
    );
  }

  if (loading) {
    return (
      <main className="wrap page page--narrow" id="main">
        <div className="empty-state card empty-state--page">
          <span className="spinner spinner--dark" aria-hidden="true" />
          <h1 className="section-title">Fetching your breakfast…</h1>
        </div>
      </main>
    );
  }

  if (!breakfast) {
    return (
      <Notice title="No breakfast is waiting for this room" actions={<BrowseMenu primary />}>
        <p className="muted">
          Nothing is arranged for this room right now. You can still order anything from the
          menu.
        </p>
      </Notice>
    );
  }

  if (breakfast.state === "upcoming") {
    return (
      <Notice
        title={`Breakfast opens at ${clock(breakfast.starts_at)}`}
        actions={<BrowseMenu />}
      >
        <p className="muted">
          {house.property} has arranged breakfast for your room. Come back to this page between{" "}
          {clock(breakfast.starts_at)} and {clock(breakfast.ends_at)} to choose it.
        </p>
      </Notice>
    );
  }

  if (breakfast.state === "ordered") {
    return (
      <Notice
        title="Breakfast has been ordered"
        actions={
          <>
            {breakfast.order_token && (
              <Link to={`/order/${breakfast.order_token}`} className="btn btn-primary">
                Follow your order
              </Link>
            )}
            <BrowseMenu />
          </>
        }
      >
        <p className="muted">
          The breakfast for this room is on its way through the kitchen and will be brought to
          the room.
        </p>
      </Notice>
    );
  }

  return (
    <main className="wrap page page--narrow bf" id="main">
      <header className="page__head bf__head">
        <div>
          <p className="eyebrow">
            Breakfast{house.room ? ` · Room ${house.room}` : ""}
          </p>
          <h1 className="page__title">Choose your breakfast</h1>
          <p className="page__sub">
            {house.property} has arranged breakfast for {guests}{" "}
            {guests === 1 ? "guest" : "guests"} in your room. Choose{" "}
            {guests === 1 ? "one" : `up to ${guests}`} before {clock(breakfast.ends_at)} and we
            will bring it to your room.
          </p>
        </div>
      </header>

      {kitchens.length > 1 && (
        <div className="bf-kitchens" role="tablist" aria-label="Restaurant">
          {kitchens.map((k) => (
            <button
              key={k.id}
              type="button"
              role="tab"
              aria-selected={k.id === activeKitchen?.id}
              className={`bf-kitchens__tab ${k.id === activeKitchen?.id ? "is-on" : ""}`}
              onClick={() => switchKitchen(k.id)}
            >
              {k.name}
              {!k.on && <small>Closed now</small>}
            </button>
          ))}
        </div>
      )}
      {kitchens.length > 1 ? (
        <p className="bf__from muted">
          One restaurant cooks the whole breakfast, so every choice comes from the same one.
        </p>
      ) : (
        activeKitchen && <p className="bf__from muted">Cooked fresh by {activeKitchen.name}.</p>
      )}

      {!shown.length ? (
        <div className="card bf-none">
          <p>Breakfast cannot be ordered right now. Please ask at the front desk.</p>
          <BrowseMenu />
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <ul className="bf-combos">
            {shown.map((c) => (
              <ComboCard
                key={c.id}
                combo={c}
                qty={picks[c.id] || 0}
                canAdd={left > 0}
                onAdd={() => change(c.id, 1)}
                onRemove={() => change(c.id, -1)}
              />
            ))}
          </ul>

          <section className="card bf-details" aria-label="Your details">
            <h2 className="bf-details__title">Who is it for?</h2>
            <label className="field" htmlFor="bf-name">
              <span className="field-label">
                Full name <span className="req">*</span>
              </span>
              <input
                id="bf-name"
                className={`input ${errors.name ? "invalid" : ""}`}
                value={form.name}
                onChange={(e) => {
                  setForm((f) => ({ ...f, name: e.target.value }));
                  setErrors((p) => ({ ...p, name: null }));
                }}
                placeholder="e.g. Radhika Sharma"
                autoComplete="name"
              />
              {errors.name && <span className="field-error">{errors.name}</span>}
            </label>

            <div className="field">
              <label className="field-label" htmlFor="bf-phone">
                WhatsApp mobile number <span className="req">*</span>
              </label>
              <div className="phone-group">
                <span className="phone-prefix">+91</span>
                <input
                  id="bf-phone"
                  className={`input ${errors.phone ? "invalid" : ""}`}
                  value={formatPhone(form.phone)}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, "").slice(0, 10) }));
                    setErrors((p) => ({ ...p, phone: null }));
                  }}
                  inputMode="numeric"
                  placeholder="98765 43210"
                  autoComplete="tel-national"
                />
              </div>
              {errors.phone ? (
                <span className="field-error">{errors.phone}</span>
              ) : (
                <span className="field-hint">We send order updates here on WhatsApp.</span>
              )}
            </div>

            <label className="field" htmlFor="bf-note">
              <span className="field-label">
                Note for the kitchen <span className="opt">optional</span>
              </span>
              <input
                id="bf-note"
                className="input"
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 200))}
                placeholder="e.g. less sugar in the tea"
              />
            </label>
          </section>

          <div className="bf-bar">
            <div className="bf-bar__info" aria-live="polite">
              <strong>
                {chosen} of {guests} chosen
              </strong>
              {chosen > 0 && left > 0 && (
                <span>Breakfast is ordered once for the room.</span>
              )}
            </div>
            <button type="submit" className="btn btn-gold bf-bar__cta" disabled={busy || !chosen}>
              {busy ? (
                <>
                  <span className="spinner" aria-hidden="true" /> Ordering…
                </>
              ) : (
                <>
                  Order breakfast <ArrowIcon size={16} />
                </>
              )}
            </button>
          </div>
          {failure && (
            <p className="side-card__error bf__error" role="alert">
              {failure}
            </p>
          )}
        </form>
      )}

      <p className="bf__more">
        Want something else as well? <Link to="/menu">Browse the full menu</Link>
      </p>
    </main>
  );
}
