import { useMemo, useState } from "react";
import { deleteCombo, listCombos, listDishes, listKitchens, saveCombo, setComboActive } from "../api";
import { Badge, ConfirmButton, Drawer, Field, LoadState, PageHead, Switch } from "../ui";
import { fromPaise, toPaise, useLoad, useNotice } from "../helpers";
import { rupees } from "../../utils/format";
import "./breakfast.css";

/**
 * Breakfast combos, for the super admin (migration 0040).
 *
 * A combo is one guest's breakfast at a set price, made from the dishes of a
 * single restaurant. An accommodation partner picks a price per guest for a
 * room; that room's guest is shown the combos of exactly that price -- never
 * a dearer or a cheaper one, and never the price itself.
 */

const PRICES = [100, 200, 300, 400];

const contents = (combo) =>
  combo.items
    .map((i) => (i.qty > 1 ? `${i.qty} × ${i.dish?.name}` : i.dish?.name))
    .filter(Boolean)
    .join(" · ");

/* What the combo's dishes cost on the ordinary menu, to price it against. */
const menuValue = (items) => items.reduce((n, i) => n + (i.dish?.price_paise ?? 0) * i.qty, 0);

function ComboForm({ initial, kitchens, dishes, onSaved, onClose }) {
  const isNew = !initial.id;
  const [f, setF] = useState(() => ({
    kitchen_id: initial.kitchen_id ?? "",
    name: initial.name ?? "",
    description: initial.description ?? "",
    price: initial.price_paise ? fromPaise(initial.price_paise) : "",
    is_active: initial.is_active ?? true,
  }));
  /* dish id -> how many of it one breakfast has */
  const [picked, setPicked] = useState(() =>
    Object.fromEntries((initial.items ?? []).map((i) => [i.dish.id, i.qty])),
  );
  const [search, setSearch] = useState("");
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const notify = useNotice();

  const ofKitchen = useMemo(
    () => dishes.filter((d) => d.kitchen?.id === f.kitchen_id),
    [dishes, f.kitchen_id],
  );
  const q = search.trim().toLowerCase();
  const listed = ofKitchen
    .filter((d) => !q || d.name.toLowerCase().includes(q) || picked[d.id])
    .sort((a, b) => Boolean(picked[b.id]) - Boolean(picked[a.id]) || a.name.localeCompare(b.name));

  const chosen = ofKitchen.filter((d) => picked[d.id] > 0);
  const value = chosen.reduce((n, d) => n + d.price_paise * picked[d.id], 0);
  const pricePaise = toPaise(f.price);

  const setQty = (id, by) =>
    setPicked((p) => ({ ...p, [id]: Math.max(0, Math.min(10, (p[id] || 0) + by)) }));

  const submit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!f.kitchen_id) errs.kitchen_id = "Choose the restaurant that cooks it.";
    if (f.name.trim().length < 3) errs.name = "Guests see this name.";
    if (!(pricePaise > 0) || pricePaise % 100 !== 0) errs.price = "A whole number of rupees.";
    if (!chosen.length) errs.items = "Add at least one dish.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      await saveCombo({
        id: initial.id ?? null,
        kitchen_id: f.kitchen_id,
        name: f.name.trim(),
        description: f.description.trim(),
        price_paise: pricePaise,
        is_active: f.is_active,
        items: chosen.map((d) => ({ id: d.id, qty: picked[d.id] })),
      });
      notify(isNew ? `${f.name.trim()} created` : `${f.name.trim()} saved`);
      onSaved();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      title={isNew ? "New breakfast combo" : `Edit ${initial.name}`}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          {!isNew && (
            <ConfirmButton
              confirm="Delete for good?"
              onConfirm={async () => {
                try {
                  await deleteCombo(initial.id);
                  notify(`${initial.name} deleted`);
                  onSaved();
                } catch (err) {
                  notify(err.message, "error");
                }
              }}
            >
              Delete
            </ConfirmButton>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="combo-form" className="btn btn-primary" disabled={busy}>
            {busy ? "Saving…" : "Save combo"}
          </button>
        </>
      }
    >
      <form id="combo-form" className="adm-form" onSubmit={submit} noValidate>
        <Field label="Restaurant" required error={errors.kitchen_id} hint="Every dish in a combo comes from this one restaurant">
          <select
            className="input"
            value={f.kitchen_id}
            onChange={(e) => {
              setF((s) => ({ ...s, kitchen_id: e.target.value }));
              setPicked({});
            }}
          >
            <option value="">Choose…</option>
            {kitchens.map((k) => (
              <option key={k.id} value={k.id}>
                {k.place_name}
                {k.is_active ? "" : " (switched off)"}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Price per guest (₹)" required error={errors.price} hint="Only rooms scheduled at this price see it">
          <input
            className="input"
            inputMode="numeric"
            value={f.price}
            onChange={(e) => setF((s) => ({ ...s, price: e.target.value.replace(/[^\d]/g, "") }))}
          />
          <span className="adm-bf-prices">
            {PRICES.map((p) => (
              <button
                key={p}
                type="button"
                className={`adm-bf-price ${Number(f.price) === p ? "is-on" : ""}`}
                onClick={() => setF((s) => ({ ...s, price: String(p) }))}
              >
                ₹{p}
              </button>
            ))}
          </span>
        </Field>

        <Field label="Name" required wide error={errors.name} hint="What the guest reads, e.g. Braj Breakfast">
          <input
            className="input"
            value={f.name}
            maxLength={60}
            onChange={(e) => setF((s) => ({ ...s, name: e.target.value }))}
          />
        </Field>

        <Field label="A line about it" wide hint="Optional. The dishes are listed for the guest anyway.">
          <input
            className="input"
            value={f.description}
            maxLength={140}
            onChange={(e) => setF((s) => ({ ...s, description: e.target.value }))}
          />
        </Field>

        <div className="adm-field--wide adm-bf-dishes">
          <div className="adm-bf-dishes__head">
            <span className="field-label">
              What one breakfast has <span className="req">*</span>
            </span>
            {f.kitchen_id && ofKitchen.length > 8 && (
              <input
                className="input adm-bf-dishes__search"
                type="search"
                placeholder="Find a dish"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
          </div>

          {!f.kitchen_id ? (
            <p className="adm-muted">Choose the restaurant first.</p>
          ) : !ofKitchen.length ? (
            <p className="adm-muted">This restaurant has no dishes on the menu yet.</p>
          ) : (
            <ul className="adm-bf-dishlist">
              {listed.map((d) => {
                const n = picked[d.id] || 0;
                return (
                  <li key={d.id} className={n ? "is-in" : ""}>
                    <span className="adm-bf-dishlist__name">
                      {d.name}
                      <small>
                        {rupees(d.price_paise)} on the menu
                        {d.is_available ? "" : " · switched off"}
                      </small>
                    </span>
                    {n ? (
                      <span className="adm-bf-qty">
                        <button type="button" onClick={() => setQty(d.id, -1)} aria-label={`One fewer ${d.name}`}>
                          −
                        </button>
                        <strong>{n}</strong>
                        <button type="button" onClick={() => setQty(d.id, 1)} aria-label={`One more ${d.name}`}>
                          +
                        </button>
                      </span>
                    ) : (
                      <button type="button" className="btn btn-ghost adm-btn-sm" onClick={() => setQty(d.id, 1)}>
                        Add
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {errors.items && <span className="field-error">{errors.items}</span>}
          {chosen.length > 0 && (
            <p className="adm-bf-value">
              On the menu these dishes come to <strong>{rupees(value)}</strong>
              {pricePaise > 0 && (
                <>
                  {" "}
                  · the combo is <strong>{rupees(pricePaise)}</strong> per guest
                </>
              )}
            </p>
          )}
        </div>

        <label className="adm-check adm-field--wide">
          <input
            type="checkbox"
            checked={f.is_active}
            onChange={(e) => setF((s) => ({ ...s, is_active: e.target.checked }))}
          />{" "}
          Active — offered to rooms scheduled at this price
        </label>
      </form>
    </Drawer>
  );
}

export default function BreakfastPage() {
  const { data, error, loading, reload, setData } = useLoad(async () => {
    const [combos, kitchens, dishes] = await Promise.all([listCombos(), listKitchens(), listDishes()]);
    return { combos, kitchens, dishes };
  });
  const [editing, setEditing] = useState(null);
  const notify = useNotice();
  const combos = useMemo(() => data?.combos ?? [], [data]);

  /* One group per price, cheapest first: that is how a partner chooses. */
  const tiers = useMemo(() => {
    const map = new Map();
    for (const c of combos) {
      if (!map.has(c.price_paise)) map.set(c.price_paise, []);
      map.get(c.price_paise).push(c);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [combos]);

  const toggle = async (c, on) => {
    try {
      await setComboActive(c.id, on);
      setData({ ...data, combos: combos.map((x) => (x.id === c.id ? { ...x, is_active: on } : x)) });
      notify(on ? `${c.name} is offered` : `${c.name} is switched off`);
    } catch (e) {
      notify(e.message, "error");
    }
  };

  return (
    <>
      <PageHead
        title="Breakfast combos"
        sub="One combo is one guest’s breakfast at a set price, made from a single restaurant’s dishes. A room is shown only the combos of the price its accommodation partner chose — and never the price."
      >
        <button type="button" className="btn adm-btn-action" onClick={() => setEditing({})}>
          New combo
        </button>
      </PageHead>

      <LoadState
        loading={loading && !data}
        error={error}
        onRetry={reload}
        empty={data && !combos.length}
        emptyText="No combos yet. Accommodation partners can schedule breakfast once there is at least one."
      />

      {tiers.map(([price, list]) => {
        const live = list.filter((c) => c.is_active && c.kitchen?.is_active).length;
        return (
          <section key={price} className="adm-bf-tier">
            <h2 className="adm-bf-tier__title">
              {rupees(price)} per guest
              <Badge tone={live ? "ok" : "bad"}>
                {live ? `${live} on offer` : "Not offered — partners cannot choose this price"}
              </Badge>
            </h2>
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Combo</th>
                    <th>Restaurant</th>
                    <th>Menu value</th>
                    <th>Active</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.map((c) => (
                    <tr key={c.id} className={c.is_active ? "" : "is-off"}>
                      <td className="adm-cell-main">
                        <strong>{c.name}</strong>
                        <small>{contents(c)}</small>
                      </td>
                      <td data-label="Restaurant">
                        {c.kitchen?.place_name}
                        {c.kitchen && !c.kitchen.is_active && (
                          <>
                            {" "}
                            <Badge tone="bad">switched off</Badge>
                          </>
                        )}
                      </td>
                      <td data-label="Menu value">{rupees(menuValue(c.items))}</td>
                      <td data-label="Active">
                        <Switch checked={c.is_active} label={`${c.name} active`} onChange={(on) => toggle(c, on)} />
                      </td>
                      <td className="actions">
                        <button type="button" className="btn btn-ghost adm-btn-sm" onClick={() => setEditing(c)}>
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      {editing && (
        <ComboForm
          initial={editing}
          kitchens={data.kitchens}
          dishes={data.dishes}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}
