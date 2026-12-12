import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { Cloche } from "../components/Icons";
import {
  BOOKING_STATE,
  cancelBreakfast,
  clock,
  dayLabel,
  fetchPartnerDashboard,
  isCharged,
  scheduleBreakfast,
} from "../lib/breakfast";
import { rupees } from "../utils/format";
import "./partner.css";

/**
 * An accommodation partner's breakfast page, at /partner/<token>.
 *
 * The partner schedules breakfast for a room -- guests, a price per guest,
 * the mornings and the hours -- and the room's guest then orders it from the
 * QR in those hours. It goes on the partner's credit: reserved when scheduled,
 * charged in full once the hours open, ordered or not. Until they open a
 * morning can be cancelled here.
 *
 * There is no sign-in. The link is private and the token in it is checked by
 * the database on every read and every change (migration 0040), so this page
 * holds no authority of its own. Loaded as its own chunk; guests never
 * download it.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "2026-12-13" plus n days, as the same kind of string. */
const addDays = (iso, n) => {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
};
const daysBetween = (from, to) => {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / 86400000) + 1 : 0;
};

function Frame({ place, children }) {
  return (
    <div className="ptr">
      <header className="ptr-top">
        <span className="ptr-top__brand">
          <Cloche size={30} />
          <span>
            <strong>In Room Dining</strong>
            <small>{place ? place.name : "Breakfast for your guests"}</small>
          </span>
        </span>
      </header>
      <main className="ptr-main" id="main">
        {children}
      </main>
    </div>
  );
}

function Credit({ credit }) {
  const owed = credit.owed_paise;
  const available = Math.max(credit.available_paise, 0);
  return (
    <section className="ptr-credit" aria-label="Your credit">
      <div className="ptr-credit__lead">
        <small>Available to schedule</small>
        <strong>{rupees(available)}</strong>
      </div>
      <dl className="ptr-credit__rest">
        <div>
          <dt>{owed < 0 ? "Paid ahead" : "To pay"}</dt>
          <dd>{rupees(Math.abs(owed))}</dd>
        </div>
        <div>
          <dt>Reserved</dt>
          <dd>{rupees(credit.reserved_paise)}</dd>
        </div>
        <div>
          <dt>Credit line</dt>
          <dd>{rupees(credit.limit_paise)}</dd>
        </div>
      </dl>
    </section>
  );
}

function ScheduleForm({ token, data, onDone }) {
  const { rooms, tiers, credit, today } = data;
  const tomorrow = addDays(today, 1);
  const [f, setF] = useState({
    roomId: "",
    guests: 2,
    pricePaise: tiers.length === 1 ? tiers[0].price_paise : null,
    from: tomorrow,
    to: tomorrow,
    starts: "07:00",
    ends: "11:00",
  });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);

  const set = (k, v) => {
    setFailure(null);
    setErrors((e) => ({ ...e, [k]: null }));
    setF((s) => {
      const next = { ...s, [k]: v };
      /* the last morning can never be before the first */
      if (k === "from" && next.to < v) next.to = v;
      return next;
    });
  };

  const mornings = daysBetween(f.from, f.to);
  const total = f.pricePaise && mornings > 0 ? mornings * f.guests * f.pricePaise : 0;
  const available = Math.max(credit.available_paise, 0);
  const short = total > available;
  const tier = tiers.find((t) => t.price_paise === f.pricePaise);

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!f.roomId) errs.roomId = "Choose the room.";
    if (!f.pricePaise) errs.pricePaise = "Choose a price.";
    if (!f.from || f.from < today) errs.from = "From today onwards.";
    if (!f.to || f.to < f.from) errs.to = "On or after the first morning.";
    else if (mornings > 31) errs.to = "At most 31 mornings at a time.";
    if (!f.starts || !f.ends || f.ends <= f.starts) errs.ends = "After the opening time.";
    setErrors(errs);
    if (Object.keys(errs).length || short) return;

    setBusy(true);
    setFailure(null);
    try {
      const done = await scheduleBreakfast(token, f);
      const room = rooms.find((r) => r.id === f.roomId)?.room_number;
      onDone(
        `Breakfast scheduled for Room ${room}: ${done.mornings} ${done.mornings === 1 ? "morning" : "mornings"}, ${rupees(done.amount_paise)}.`,
      );
      setF((s) => ({ ...s, roomId: "" }));
    } catch (err) {
      setFailure(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!tiers.length) {
    return (
      <section className="ptr-card">
        <h2>Schedule breakfast</h2>
        <p className="ptr-muted">
          Breakfast cannot be scheduled just now. Please contact In Room Dining.
        </p>
      </section>
    );
  }
  if (!rooms.length) {
    return (
      <section className="ptr-card">
        <h2>Schedule breakfast</h2>
        <p className="ptr-muted">
          No rooms are set up for you yet. Please contact In Room Dining.
        </p>
      </section>
    );
  }

  return (
    <section className="ptr-card">
      <h2>Schedule breakfast</h2>
      <form className="ptr-form" onSubmit={submit} noValidate>
        <label className="field">
          <span className="field-label">Room</span>
          <select
            className={`input ${errors.roomId ? "invalid" : ""}`}
            value={f.roomId}
            onChange={(e) => set("roomId", e.target.value)}
          >
            <option value="">Choose a room…</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                Room {r.room_number}
              </option>
            ))}
          </select>
          {errors.roomId && <span className="field-error">{errors.roomId}</span>}
        </label>

        <div className="field">
          <span className="field-label" id="ptr-guests">
            Guests
          </span>
          <div className="ptr-count" role="group" aria-labelledby="ptr-guests">
            <button
              type="button"
              onClick={() => set("guests", Math.max(1, f.guests - 1))}
              disabled={f.guests <= 1}
              aria-label="One guest fewer"
            >
              −
            </button>
            <strong aria-live="polite">{f.guests}</strong>
            <button
              type="button"
              onClick={() => set("guests", Math.min(20, f.guests + 1))}
              disabled={f.guests >= 20}
              aria-label="One guest more"
            >
              +
            </button>
          </div>
        </div>

        <fieldset className="field ptr-form__wide ptr-tiers">
          <legend className="field-label">Breakfast for each guest</legend>
          <div className="ptr-tiers__list">
            {tiers.map((t) => (
              <label key={t.price_paise} className={`ptr-tier ${f.pricePaise === t.price_paise ? "is-on" : ""}`}>
                <input
                  type="radio"
                  name="tier"
                  checked={f.pricePaise === t.price_paise}
                  onChange={() => set("pricePaise", t.price_paise)}
                />
                <strong>{rupees(t.price_paise)}</strong>
                <small>{t.names.join(" · ")}</small>
              </label>
            ))}
          </div>
          {errors.pricePaise ? (
            <span className="field-error">{errors.pricePaise}</span>
          ) : (
            <span className="field-hint">
              Your guest chooses from these and is never shown the price.
            </span>
          )}
        </fieldset>

        <label className="field">
          <span className="field-label">First morning</span>
          <input
            type="date"
            className={`input ${errors.from ? "invalid" : ""}`}
            min={today}
            value={f.from}
            onChange={(e) => set("from", e.target.value)}
          />
          {errors.from && <span className="field-error">{errors.from}</span>}
        </label>
        <label className="field">
          <span className="field-label">Last morning</span>
          <input
            type="date"
            className={`input ${errors.to ? "invalid" : ""}`}
            min={f.from || today}
            value={f.to}
            onChange={(e) => set("to", e.target.value)}
          />
          {errors.to ? (
            <span className="field-error">{errors.to}</span>
          ) : (
            <span className="field-hint">The same date for a single morning.</span>
          )}
        </label>

        <label className="field">
          <span className="field-label">Guests may order from</span>
          <input
            type="time"
            className="input"
            value={f.starts}
            onChange={(e) => set("starts", e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Until</span>
          <input
            type="time"
            className={`input ${errors.ends ? "invalid" : ""}`}
            value={f.ends}
            onChange={(e) => set("ends", e.target.value)}
          />
          {errors.ends && <span className="field-error">{errors.ends}</span>}
        </label>

        <div className="ptr-form__wide ptr-sum">
          {total > 0 ? (
            <>
              <p className="ptr-sum__line">
                {mornings} {mornings === 1 ? "morning" : "mornings"} × {f.guests}{" "}
                {f.guests === 1 ? "guest" : "guests"} × {rupees(f.pricePaise)}
                <strong>{rupees(total)}</strong>
              </p>
              {short ? (
                <p className="ptr-sum__short" role="alert">
                  Not enough credit: {rupees(available)} is available. Reduce the mornings or
                  guests, or settle your account with In Room Dining.
                </p>
              ) : (
                <p className="ptr-muted">
                  {tier ? `${tier.combos} ${tier.combos === 1 ? "choice" : "choices"} for your guest. ` : ""}
                  {rupees(available - total)} of credit will be left.
                </p>
              )}
            </>
          ) : (
            <p className="ptr-muted">Choose a room, a price and the mornings.</p>
          )}
          <p className="ptr-rule">
            You can cancel a morning until its breakfast time opens. From then it is charged in
            full, whether your guest orders all of it, some of it or none.
          </p>
          <button type="submit" className="btn btn-gold btn-block" disabled={busy || short || !total}>
            {busy ? "Scheduling…" : "Schedule breakfast"}
          </button>
          {failure && (
            <p className="ptr-sum__short" role="alert">
              {failure}
            </p>
          )}
        </div>
      </form>
    </section>
  );
}

function BookingRow({ b, onCancel, busy }) {
  const state = BOOKING_STATE[b.state] ?? { label: b.state, tone: "muted" };
  const [asking, setAsking] = useState(false);
  return (
    <li className={`ptr-booking ${b.state === "cancelled" ? "is-off" : ""}`}>
      <div className="ptr-booking__main">
        <strong>
          Room {b.room_number} · {dayLabel(b.serve_date)}
        </strong>
        <span>
          {clock(b.starts_at)} – {clock(b.ends_at)} · {b.guests} {b.guests === 1 ? "guest" : "guests"} ×{" "}
          {rupees(b.price_paise)}
        </span>
        {b.state === "ordered" && b.order_no && (
          <span>
            Order {b.order_no} · {b.ordered_qty} of {b.guests} ordered
          </span>
        )}
      </div>
      <div className="ptr-booking__side">
        <span className={`ptr-badge ptr-badge--${state.tone}`}>{state.label}</span>
        {b.state !== "cancelled" && (
          <span className="ptr-booking__amt">
            {rupees(b.amount_paise)}
            <small>{isCharged(b) ? "charged" : "reserved"}</small>
          </span>
        )}
      </div>
      {b.state === "upcoming" &&
        (asking ? (
          <div className="ptr-booking__ask">
            <span>Cancel this morning?</span>
            <button type="button" className="btn btn-primary ptr-btn-sm" disabled={busy} onClick={() => onCancel(b)}>
              {busy ? "Cancelling…" : "Yes, cancel"}
            </button>
            <button type="button" className="btn btn-ghost ptr-btn-sm" disabled={busy} onClick={() => setAsking(false)}>
              Keep it
            </button>
          </div>
        ) : (
          <button type="button" className="ptr-booking__cancel" onClick={() => setAsking(true)}>
            Cancel
          </button>
        ))}
    </li>
  );
}

function Bookings({ title, list, empty, onCancel, cancelling }) {
  return (
    <section className="ptr-card">
      <h2>{title}</h2>
      {!list.length ? (
        <p className="ptr-muted">{empty}</p>
      ) : (
        <ul className="ptr-bookings">
          {list.map((b) => (
            <BookingRow key={b.id} b={b} onCancel={onCancel} busy={cancelling === b.id} />
          ))}
        </ul>
      )}
    </section>
  );
}

const PAYMENT_KIND = { settlement: "Payment received", deposit: "Deposit received", adjustment: "Adjustment" };

export default function PartnerApp() {
  const { token } = useParams();
  /* Not even the shape of a link we give out: say so without asking anyone. */
  const wellFormed = UUID.test(token ?? "");
  const [state, setState] = useState({
    status: wellFormed ? "loading" : "invalid",
    data: null,
    error: null,
  });
  const [notice, setNotice] = useState(null);
  const [cancelling, setCancelling] = useState(null);

  const read = useCallback(
    () =>
      fetchPartnerDashboard(token).then(
        (data) => ({ data }),
        (e) => ({ error: e.message }),
      ),
    [token],
  );
  const apply = useCallback((result) => {
    setState((s) => {
      /* keep what is on screen if a refresh fails */
      if (result.error) return s.data ? s : { status: "error", data: null, error: result.error };
      return result.data
        ? { status: "ok", data: result.data, error: null }
        : { status: "invalid", data: null, error: null };
    });
  }, []);
  const load = useCallback(() => read().then(apply), [read, apply]);

  useEffect(() => {
    if (!wellFormed) return undefined;
    read().then(apply);
    /* mornings open and guests order while the page sits on a front desk */
    const tick = () => {
      if (document.visibilityState === "visible") read().then(apply);
    };
    const t = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [wellFormed, read, apply]);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = "Breakfast · In Room Dining";
    /* A private link: out of search engines, and never passed on as a referrer. */
    const tags = [
      ["robots", "noindex, nofollow"],
      ["referrer", "no-referrer"],
    ].map(([name, content]) => {
      const m = document.createElement("meta");
      m.name = name;
      m.content = content;
      document.head.appendChild(m);
      return m;
    });
    return () => {
      document.title = prevTitle;
      tags.forEach((m) => m.remove());
    };
  }, []);

  const data = state.data;
  const groups = useMemo(() => {
    const all = data?.bookings ?? [];
    const today = data?.today;
    /* soonest first for what is ahead; the server sends newest first */
    const ahead = all
      .filter((b) => b.state !== "cancelled" && b.serve_date > today)
      .sort((a, b) => a.serve_date.localeCompare(b.serve_date) || a.room_number.localeCompare(b.room_number, undefined, { numeric: true }));
    return {
      today: all.filter((b) => b.state !== "cancelled" && b.serve_date === today),
      ahead,
      past: all.filter((b) => b.state === "cancelled" || b.serve_date < today).slice(0, 40),
    };
  }, [data]);

  const cancel = async (b) => {
    setCancelling(b.id);
    try {
      await cancelBreakfast(token, [b.id]);
      setNotice({ tone: "ok", text: `Cancelled breakfast for Room ${b.room_number} on ${dayLabel(b.serve_date)}.` });
    } catch (e) {
      setNotice({ tone: "error", text: e.message });
    } finally {
      await load();
      setCancelling(null);
    }
  };

  if (state.status === "loading")
    return (
      <Frame>
        <div className="ptr-card ptr-state">
          <span className="spinner spinner--dark" aria-hidden="true" /> Loading…
        </div>
      </Frame>
    );

  if (state.status === "invalid")
    return (
      <Frame>
        <div className="ptr-card ptr-state">
          <h1>This link is not valid</h1>
          <p className="ptr-muted">
            It may have been replaced. Please ask In Room Dining for your current link.
          </p>
        </div>
      </Frame>
    );

  if (state.status === "error")
    return (
      <Frame>
        <div className="ptr-card ptr-state">
          <h1>Something went wrong</h1>
          <p className="ptr-muted">{state.error}</p>
          <button type="button" className="btn btn-ghost" onClick={load}>
            Try again
          </button>
        </div>
      </Frame>
    );

  return (
    <Frame place={data.place}>
      <div className="ptr-head">
        <p className="eyebrow">Breakfast for your guests</p>
        <h1>{data.place.name}</h1>
      </div>

      {notice && (
        <p className={`ptr-notice ptr-notice--${notice.tone}`} role="status">
          {notice.text}
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
            ×
          </button>
        </p>
      )}

      <Credit credit={data.credit} />

      <div className="ptr-grid">
        <ScheduleForm
          /* a fresh form once the credit or the prices change under it */
          key={`${data.credit.available_paise}:${data.tiers.length}`}
          token={token}
          data={data}
          onDone={(text) => {
            setNotice({ tone: "ok", text });
            load();
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />

        <div className="ptr-col">
          <Bookings
            title="This morning"
            list={groups.today}
            empty="No breakfast is scheduled for today."
            onCancel={cancel}
            cancelling={cancelling}
          />
          <Bookings
            title="Coming mornings"
            list={groups.ahead}
            empty="Nothing is scheduled ahead."
            onCancel={cancel}
            cancelling={cancelling}
          />
        </div>
      </div>

      {groups.past.length > 0 && (
        <Bookings title="Earlier and cancelled" list={groups.past} onCancel={cancel} cancelling={cancelling} />
      )}

      {data.payments.length > 0 && (
        <section className="ptr-card">
          <h2>Your payments</h2>
          <ul className="ptr-bookings">
            {data.payments.map((p) => (
              <li key={p.id} className="ptr-booking">
                <div className="ptr-booking__main">
                  <strong>{PAYMENT_KIND[p.kind] ?? p.kind}</strong>
                  <span>
                    {new Date(p.created_at).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                    {p.note ? ` · ${p.note}` : ""}
                  </span>
                </div>
                <div className="ptr-booking__side">
                  <span className="ptr-booking__amt">
                    {p.amount_paise < 0 ? "− " : ""}
                    {rupees(Math.abs(p.amount_paise))}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="ptr-foot">
        Keep this link private: anyone who has it can schedule breakfast on your account.
      </p>
    </Frame>
  );
}
