import { useState } from "react";
import {
  listPartnerCredit,
  loadPartnerStatement,
  recordPartnerPayment,
  resetPartnerLink,
  setCreditLimit,
} from "../api";
import { Badge, ConfirmButton, Drawer, Field, LoadState, PageHead } from "../ui";
import { fromPaise, toPaise, useLoad, useNotice } from "../helpers";
import { rupees } from "../../utils/format";
import { BOOKING_STATE, clock, dayLabel, isCharged } from "../../lib/breakfast";
import "./breakfast.css";

/**
 * What each accommodation partner owes for scheduled breakfasts, for the super
 * admin (migration 0040).
 *
 * A partner schedules breakfast on credit. A morning is reserved against the
 * credit line when it is scheduled and charged in full once its hours open,
 * whether the guest orders or not. What the partner pays is recorded here: a
 * settlement of what is owed, or a deposit ahead of it. Both give credit back.
 */

const SITE = (import.meta.env.VITE_SITE_URL || "https://www.inroomdining.in").replace(/\/$/, "");
const linkOf = (token) => `${SITE}/partner/${token}`;

const KIND = {
  settlement: "Settlement",
  deposit: "Deposit",
  adjustment: "Adjustment",
};

const when = (iso) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

function Tiles({ credit }) {
  const owed = credit.owed_paise;
  return (
    <dl className="adm-bf-tiles">
      <div className="is-lead">
        <dt>Available to schedule</dt>
        <dd>{rupees(Math.max(credit.available_paise, 0))}</dd>
      </div>
      <div>
        <dt>{owed < 0 ? "Paid ahead" : "Owed now"}</dt>
        <dd className={owed > 0 ? "is-owed" : ""}>{rupees(Math.abs(owed))}</dd>
      </div>
      <div>
        <dt>Reserved for coming mornings</dt>
        <dd>{rupees(credit.reserved_paise)}</dd>
      </div>
      <div>
        <dt>Credit line</dt>
        <dd>{rupees(credit.limit_paise)}</dd>
      </div>
    </dl>
  );
}

function PaymentForm({ place, onDone }) {
  const [kind, setKind] = useState("settlement");
  const [amount, setAmount] = useState("");
  const [sign, setSign] = useState("+");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const notify = useNotice();

  const submit = async (e) => {
    e.preventDefault();
    const paise = toPaise(amount);
    const errs = {};
    if (!(paise > 0)) errs.amount = "More than zero.";
    if (kind === "adjustment" && !note.trim()) errs.note = "Say what the adjustment is for.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const signed = kind === "adjustment" && sign === "-" ? -paise : paise;
      await recordPartnerPayment(place.place_id, kind, signed, note.trim());
      notify(`${KIND[kind]} of ${rupees(paise)} recorded for ${place.name}`);
      setAmount("");
      setNote("");
      onDone();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="adm-form adm-bf-box" onSubmit={submit} noValidate>
      <h3 className="adm-section-title">Record money from this partner</h3>
      <Field label="What it is">
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="settlement">Settlement — paid what was owed</option>
          <option value="deposit">Deposit — paid ahead</option>
          <option value="adjustment">Adjustment — a correction</option>
        </select>
      </Field>
      <Field label="Amount (₹)" required error={errors.amount}>
        <input
          className="input"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </Field>
      {kind === "adjustment" && (
        <Field label="Which way">
          <select className="input" value={sign} onChange={(e) => setSign(e.target.value)}>
            <option value="+">Give credit back to the partner</option>
            <option value="-">Charge the partner more</option>
          </select>
        </Field>
      )}
      <Field
        label="Note"
        wide={kind !== "adjustment"}
        required={kind === "adjustment"}
        error={errors.note}
        hint="e.g. UPI on 12 Dec, or why it was adjusted"
      >
        <input className="input" value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="adm-field--wide">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Record"}
        </button>
      </div>
    </form>
  );
}

function LimitForm({ place, credit, onDone }) {
  const [limit, setLimit] = useState(() => fromPaise(credit.limit_paise));
  const [busy, setBusy] = useState(false);
  const notify = useNotice();
  const paise = toPaise(limit);
  const changed = paise !== credit.limit_paise;

  const save = async (e) => {
    e.preventDefault();
    if (!(paise >= 0)) return;
    setBusy(true);
    try {
      await setCreditLimit(place.place_id, paise);
      notify(`${place.name}'s credit line is now ${rupees(paise)}`);
      onDone();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="adm-bf-box" onSubmit={save}>
      <h3 className="adm-section-title">Credit line</h3>
      <p className="adm-muted">
        How much breakfast this partner may have unpaid and scheduled at once.
      </p>
      <div className="adm-bf-inline">
        <Field label="Credit line (₹)">
          <input className="input" inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} />
        </Field>
        <button type="submit" className="btn btn-ghost" disabled={busy || !changed || !(paise >= 0)}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

function LinkBox({ place, onDone }) {
  const notify = useNotice();
  const url = linkOf(place.token);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      notify("Link copied");
    } catch {
      notify("Could not copy. Select the link and copy it by hand.", "error");
    }
  };
  return (
    <div className="adm-bf-box">
      <h3 className="adm-section-title">The partner’s breakfast page</h3>
      <p className="adm-muted">
        Whoever holds this link can schedule breakfast on {place.name}’s credit, with no sign-in.
        Send it only to the partner.
      </p>
      <input className="input adm-mono" readOnly value={url} onFocus={(e) => e.target.select()} />
      <div className="adm-bf-linkrow">
        <button type="button" className="btn btn-ghost adm-btn-sm" onClick={copy}>
          Copy link
        </button>
        <a className="btn btn-ghost adm-btn-sm" href={`/partner/${place.token}`} target="_blank" rel="noopener">
          Open
        </a>
        <ConfirmButton
          className="btn btn-ghost adm-btn-sm"
          confirm="The old link stops working at once. Replace it?"
          onConfirm={async () => {
            try {
              await resetPartnerLink(place.place_id);
              notify("A new link is in place. Send it to the partner.");
              onDone();
            } catch (err) {
              notify(err.message, "error");
            }
          }}
        >
          Replace link
        </ConfirmButton>
      </div>
    </div>
  );
}

function Statement({ place, onChanged }) {
  const { data, error, loading, reload } = useLoad(() => loadPartnerStatement(place.place_id), [
    place.place_id,
  ]);
  const done = () => {
    reload();
    onChanged();
  };

  return (
    <div className="adm-bf-statement">
      <LoadState loading={loading && !data} error={error} onRetry={reload} />
      {data && (
        <>
          <Tiles credit={data.credit} />
          <PaymentForm place={place} onDone={done} />
          {/* remounted when the limit changes elsewhere, so it shows the saved value */}
          <LimitForm key={data.credit.limit_paise} place={place} credit={data.credit} onDone={done} />
          <LinkBox place={place} onDone={onChanged} />

          <h3 className="adm-section-title">Breakfasts</h3>
          {!data.bookings.length ? (
            <p className="adm-muted">Nothing scheduled yet.</p>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Morning</th>
                    <th>Guests</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bookings.map((b) => (
                    <tr key={b.id} className={b.state === "cancelled" ? "is-off" : ""}>
                      <td className="adm-cell-main">
                        <strong>
                          {dayLabel(b.serve_date)} · Room {b.room_number}
                        </strong>
                        <small>
                          {clock(b.starts_at)} – {clock(b.ends_at)}
                        </small>
                      </td>
                      <td data-label="Guests">
                        {b.guests} × {rupees(b.price_paise)}
                      </td>
                      <td data-label="Amount">
                        {rupees(b.amount_paise)}
                        {b.state !== "cancelled" && (
                          <small className="adm-bf-sub">{isCharged(b) ? "charged" : "reserved"}</small>
                        )}
                      </td>
                      <td data-label="Status">
                        <Badge tone={BOOKING_STATE[b.state]?.tone}>{BOOKING_STATE[b.state]?.label}</Badge>
                        {b.order_no && (
                          <small className="adm-bf-sub">
                            {b.order_no} · {b.ordered_qty} of {b.guests}
                          </small>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="adm-section-title">Money received</h3>
          {!data.payments.length ? (
            <p className="adm-muted">Nothing recorded yet.</p>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>What</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {data.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="adm-cell-main">
                        <strong>{when(p.created_at)}</strong>
                        <small>{[p.note, p.created_by].filter(Boolean).join(" · ")}</small>
                      </td>
                      <td data-label="What">{KIND[p.kind]}</td>
                      <td data-label="Amount">
                        {p.amount_paise < 0 ? "− " : ""}
                        {rupees(Math.abs(p.amount_paise))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function CreditPage() {
  const { data, error, loading, reload } = useLoad(listPartnerCredit);
  const [openId, setOpenId] = useState(null);
  const places = data ?? [];
  const open = places.find((p) => p.place_id === openId) ?? null;

  const owedTotal = places.reduce((n, p) => n + Math.max(p.credit.owed_paise, 0), 0);

  return (
    <>
      <PageHead
        title="Partner credit"
        sub="Accommodation partners schedule breakfast on credit. A morning is reserved when it is scheduled and charged in full once its breakfast hours open, whether or not the guest orders. Record what each partner pays here."
      >
        {places.length > 0 && (
          <span className="adm-bf-total">
            Owed in all <strong>{rupees(owedTotal)}</strong>
          </span>
        )}
      </PageHead>

      <LoadState
        loading={loading && !data}
        error={error}
        onRetry={reload}
        empty={data && !places.length}
        emptyText="No accommodation partners yet."
      />

      {places.length > 0 && (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Accommodation partner</th>
                <th>Owed now</th>
                <th>Reserved</th>
                <th>Available</th>
                <th>Breakfasts</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {places.map((p) => {
                const c = p.credit;
                return (
                  <tr key={p.place_id} className={p.is_active ? "" : "is-off"}>
                    <td className="adm-cell-main">
                      <strong>{p.name}</strong>
                      <small>{[p.area, p.is_active ? null : "switched off"].filter(Boolean).join(" · ")}</small>
                    </td>
                    <td data-label="Owed now">
                      {c.owed_paise > 0 ? (
                        <strong className="adm-bf-owed">{rupees(c.owed_paise)}</strong>
                      ) : c.owed_paise < 0 ? (
                        <>{rupees(-c.owed_paise)} ahead</>
                      ) : (
                        "Nothing"
                      )}
                    </td>
                    <td data-label="Reserved">{c.reserved_paise ? rupees(c.reserved_paise) : "—"}</td>
                    <td data-label="Available">
                      {rupees(Math.max(c.available_paise, 0))}
                      <small className="adm-bf-sub">of a {rupees(c.limit_paise)} line</small>
                    </td>
                    <td data-label="Breakfasts">
                      {p.today || p.upcoming
                        ? [p.today ? `${p.today} today` : null, p.upcoming ? `${p.upcoming} to come` : null]
                            .filter(Boolean)
                            .join(" · ")
                        : "—"}
                    </td>
                    <td className="actions">
                      <button type="button" className="btn btn-ghost adm-btn-sm" onClick={() => setOpenId(p.place_id)}>
                        Open
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Drawer open={Boolean(open)} title={open?.name ?? ""} onClose={() => setOpenId(null)}>
        {open && <Statement key={open.place_id} place={open} onChanged={reload} />}
      </Drawer>
    </>
  );
}
