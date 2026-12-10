import { useCallback, useMemo, useState } from "react";
import {
  deleteCuration,
  listCategories,
  listCurations,
  listDishes,
  listKitchens,
  liveCuration,
  saveCuration,
} from "../api";
import { Badge, ConfirmButton, Drawer, Field, LoadState, PageHead, Switch } from "../ui";
import { timeIn, timeOut, useLoad, useNotice } from "../helpers";
import "./curation.css";

/**
 * What leads the guest's screens, and when -- the super admin's schedules
 * (migration 0035).
 *
 * Three kinds: the "Top picks" row of dishes, the order of dish categories
 * ("What's on your mind?" and the sections of each kitchen's menu), and the
 * order of kitchens in the list. A schedule names some of them in order; they
 * come first, and everything it leaves out follows in the usual order. Each
 * schedule runs in a daily time window, on chosen days, between optional
 * dates. When two are on at once the higher priority wins.
 */

const KINDS = {
  top_picks: {
    label: "Top picks",
    noun: "dishes",
    blurb: "The dishes in the Top picks row. Without a schedule, the most-loved dishes are shown.",
  },
  category_order: {
    label: "Category order",
    noun: "categories",
    blurb: "Which kinds of dish lead “What’s on your mind?” and each kitchen’s menu. Without one, they follow the time of day.",
  },
  kitchen_order: {
    label: "Kitchen order",
    noun: "kitchens",
    blurb: "Which kitchens come first in the list. Without one, the kitchens’ list order. Closed kitchens always go last.",
  },
};

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/* "Breakfast rush · 7:00 – 11:00 · Mon–Fri · from 12 Dec" */
function whenText(c) {
  const parts = [];
  parts.push(c.starts_at ? `${timeIn(c.starts_at)} – ${timeIn(c.ends_at)}` : "All day");
  if (c.days?.length && c.days.length < 7) parts.push(c.days.map((d) => DAYS[d]).join(", "));
  const date = (d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  if (c.valid_from && c.valid_until) parts.push(`${date(c.valid_from)} – ${date(c.valid_until)}`);
  else if (c.valid_from) parts.push(`from ${date(c.valid_from)}`);
  else if (c.valid_until) parts.push(`until ${date(c.valid_until)}`);
  return parts.join(" · ");
}

const loadAll = async () => {
  const [curations, live, dishes, categories, kitchens] = await Promise.all([
    listCurations(),
    liveCuration(),
    listDishes(),
    listCategories(),
    listKitchens(),
  ]);
  return { curations, live, dishes, categories, kitchens };
};

/** Everything a schedule of each kind can name: { id, label, sub, off }. */
function useOptions(data) {
  return useMemo(() => {
    if (!data) return { top_picks: [], category_order: [], kitchen_order: [] };
    return {
      top_picks: data.dishes.map((d) => ({
        id: d.id,
        label: d.name,
        sub: d.kitchen?.place_name ?? "",
        off: !d.is_available || d.kitchen?.is_active === false,
      })),
      category_order: data.categories.map((c) => ({ id: c.id, label: c.name, sub: "", off: !c.is_active })),
      kitchen_order: data.kitchens.map((k) => ({
        id: k.id,
        label: k.place_name,
        sub: k.area ?? "",
        off: !k.is_active,
      })),
    };
  }, [data]);
}

function validate(f) {
  const e = {};
  if (f.name.trim().length < 2) e.name = "Give it a name, e.g. Breakfast rush.";
  if (!f.allDay) {
    if (!f.starts_at) e.starts_at = "When it starts.";
    if (!f.ends_at) e.ends_at = "When it ends. May be after midnight.";
  }
  if (!f.item_ids.length) e.item_ids = "Choose at least one.";
  if (f.valid_from && f.valid_until && f.valid_from > f.valid_until) e.valid_until = "Ends before it starts.";
  if (!/^-?\d+$/.test(String(f.priority).trim())) e.priority = "A whole number, e.g. 10";
  return e;
}

/** An ordered pick list: what is chosen, with up/down/remove, and a finder. */
function ItemPicker({ options, value, onChange, noun, error }) {
  const [find, setFind] = useState("");
  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const q = find.trim().toLowerCase();
  const chosen = new Set(value);
  const hits = options
    .filter((o) => !chosen.has(o.id))
    .filter((o) => !q || `${o.label} ${o.sub}`.toLowerCase().includes(q))
    .slice(0, 30);

  const move = (i, by) => {
    const next = [...value];
    const [x] = next.splice(i, 1);
    next.splice(i + by, 0, x);
    onChange(next);
  };

  return (
    <div className="field adm-field adm-field--wide">
      <span className="field-label">
        In this order<span className="req"> *</span>
      </span>
      {value.length ? (
        <ol className="cur-picked">
          {value.map((id, i) => {
            const o = byId.get(id);
            return (
              <li key={id} className={o?.off ? "is-off" : ""}>
                <span className="cur-picked__n">{i + 1}</span>
                <span className="cur-picked__text">
                  <strong>{o?.label ?? "No longer exists"}</strong>
                  {(o?.sub || o?.off) && (
                    <small>
                      {[o?.sub, o?.off && "off the menu — skipped"].filter(Boolean).join(" · ")}
                    </small>
                  )}
                </span>
                <span className="cur-picked__btns">
                  <button type="button" className="adm-icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                    ↑
                  </button>
                  <button
                    type="button"
                    className="adm-icon-btn"
                    disabled={i === value.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label="Move down"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="adm-icon-btn"
                    onClick={() => onChange(value.filter((x) => x !== id))}
                    aria-label="Remove"
                  >
                    ×
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="adm-muted">Nothing chosen yet.</p>
      )}
      {error && <span className="field-error">{error}</span>}

      <input
        className="input cur-find"
        type="search"
        placeholder={`Find ${noun} to add…`}
        value={find}
        onChange={(e) => setFind(e.target.value)}
      />
      <ul className="cur-hits">
        {hits.map((o) => (
          <li key={o.id}>
            <button type="button" onClick={() => onChange([...value, o.id])} className={o.off ? "is-off" : ""}>
              <span>
                <strong>{o.label}</strong>
                {o.sub && <small>{o.sub}</small>}
              </span>
              <span aria-hidden="true">+ Add</span>
            </button>
          </li>
        ))}
        {!hits.length && <li className="adm-muted">Nothing else matches.</li>}
      </ul>
    </div>
  );
}

function CurationForm({ initial, options, onSaved, onDeleted, onClose }) {
  const [f, setF] = useState(() => ({
    name: initial.name ?? "",
    kind: initial.kind ?? "top_picks",
    item_ids: initial.item_ids ?? [],
    allDay: !initial.starts_at,
    starts_at: timeIn(initial.starts_at),
    ends_at: timeIn(initial.ends_at),
    days: initial.days ?? [],
    valid_from: initial.valid_from ?? "",
    valid_until: initial.valid_until ?? "",
    priority: String(initial.priority ?? 0),
    is_active: initial.is_active ?? true,
  }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const notify = useNotice();
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const errs = validate(f);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const row = await saveCuration({
        id: initial.id,
        name: f.name.trim(),
        kind: f.kind,
        item_ids: f.item_ids,
        starts_at: f.allDay ? null : timeOut(f.starts_at),
        ends_at: f.allDay ? null : timeOut(f.ends_at),
        /* every day is the same as no limit */
        days: f.days.length && f.days.length < 7 ? [...f.days].sort() : null,
        valid_from: f.valid_from || null,
        valid_until: f.valid_until || null,
        priority: Number(f.priority),
        is_active: f.is_active,
      });
      notify(initial.id ? "Schedule saved" : "Schedule added");
      onSaved(row);
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const kind = KINDS[f.kind];

  return (
    <Drawer
      open
      title={initial.id ? `Edit ${initial.name}` : "New schedule"}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          {initial.id && (
            <span className="adm-menu-foot-start">
              <ConfirmButton
                className="btn btn-ghost adm-menu-delete"
                confirm="Delete this schedule?"
                onConfirm={async () => {
                  try {
                    await deleteCuration(initial.id);
                    notify("Schedule deleted");
                    onDeleted(initial.id);
                  } catch (err) {
                    notify(err.message, "error");
                  }
                }}
                disabled={busy}
              >
                Delete
              </ConfirmButton>
            </span>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="curation-form" className="btn btn-primary" disabled={busy}>
            {busy ? "Saving…" : "Save schedule"}
          </button>
        </>
      }
    >
      <form id="curation-form" className="adm-form" onSubmit={submit} noValidate>
        <Field label="Name" required error={errors.name} hint="For you, e.g. Breakfast rush or Janmashtami week">
          <input className="input" value={f.name} onChange={set("name")} />
        </Field>
        <Field label="What it orders" hint={kind.blurb}>
          <select
            className="input"
            value={f.kind}
            disabled={Boolean(initial.id)}
            onChange={(e) => setF((s) => ({ ...s, kind: e.target.value, item_ids: [] }))}
          >
            {Object.entries(KINDS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>

        <ItemPicker
          options={options[f.kind]}
          value={f.item_ids}
          noun={kind.noun}
          error={errors.item_ids}
          onChange={(item_ids) => setF((s) => ({ ...s, item_ids }))}
        />

        <h3 className="adm-section-title">When</h3>
        <label className="adm-check adm-field--wide">
          <input type="checkbox" checked={f.allDay} onChange={set("allDay")} /> All day
        </label>
        {!f.allDay && (
          <>
            <Field label="From" required error={errors.starts_at} hint="India time">
              <input className="input" type="time" value={f.starts_at} onChange={set("starts_at")} />
            </Field>
            <Field label="Until" required error={errors.ends_at} hint="May be after midnight, e.g. 01:00">
              <input className="input" type="time" value={f.ends_at} onChange={set("ends_at")} />
            </Field>
          </>
        )}
        <div className="field adm-field adm-field--wide">
          <span className="field-label">Days</span>
          <div className="cur-days" role="group" aria-label="Days">
            {DAYS.map((d, i) => {
              const on = f.days.includes(i);
              return (
                <button
                  key={d}
                  type="button"
                  className={`cur-day ${on ? "is-on" : ""}`}
                  aria-pressed={on}
                  onClick={() =>
                    setF((s) => ({ ...s, days: on ? s.days.filter((x) => x !== i) : [...s.days, i] }))
                  }
                >
                  {d}
                </button>
              );
            })}
          </div>
          <span className="field-hint">None chosen means every day.</span>
        </div>
        <Field label="Starts on" hint="Leave empty to start now">
          <input className="input" type="date" value={f.valid_from} onChange={set("valid_from")} />
        </Field>
        <Field label="Ends on" error={errors.valid_until} hint="Leave empty to keep running">
          <input className="input" type="date" value={f.valid_until} onChange={set("valid_until")} />
        </Field>
        <Field label="Priority" error={errors.priority} hint="When two are on at once, the higher wins">
          <input className="input" inputMode="numeric" value={f.priority} onChange={set("priority")} />
        </Field>
        <label className="adm-check adm-field--wide">
          <input type="checkbox" checked={f.is_active} onChange={set("is_active")} /> Switched on
        </label>
      </form>
    </Drawer>
  );
}

export default function CurationPage() {
  const { data, error, loading, reload, setData } = useLoad(loadAll);
  const [editing, setEditing] = useState(null);
  const notify = useNotice();
  const options = useOptions(data);

  const curations = data?.curations ?? [];
  const live = useMemo(() => new Map((data?.live ?? []).map((r) => [r.kind, r])), [data]);

  /* After any change, ask the database again which schedule is live. */
  const refreshLive = async (list) => {
    try {
      const fresh = await liveCuration();
      setData({ ...data, curations: list, live: fresh });
    } catch {
      setData({ ...data, curations: list });
    }
  };

  const toggle = async (c, on) => {
    try {
      const row = await saveCuration({ id: c.id, is_active: on });
      await refreshLive(curations.map((x) => (x.id === c.id ? row : x)));
      notify(on ? `${c.name} is on` : `${c.name} is off`);
    } catch (e) {
      notify(e.message, "error");
    }
  };

  const close = useCallback(() => setEditing(null), []);

  return (
    <>
      <PageHead
        title="Top picks & order"
        sub="What guests see first, and when. A schedule puts its choices first; everything else follows in the usual order."
      >
        <button type="button" className="btn adm-btn-action" onClick={() => setEditing({})} disabled={!data}>
          New schedule
        </button>
      </PageHead>

      <LoadState loading={loading && !data} error={error} onRetry={reload} />

      {data &&
        Object.entries(KINDS).map(([kind, meta]) => {
          const rows = curations.filter((c) => c.kind === kind);
          const now = live.get(kind);
          return (
            <section key={kind} className="cur-kind">
              <header className="cur-kind__head">
                <div>
                  <h2>{meta.label}</h2>
                  <p className="adm-muted">{meta.blurb}</p>
                </div>
                <p className="cur-kind__live">
                  Showing now: <strong>{now ? now.name : "the usual order"}</strong>
                </p>
              </header>

              {rows.length ? (
                <ul className="cur-list">
                  {rows.map((c) => (
                    <li key={c.id} className={`cur-row ${c.is_active ? "" : "is-off"}`}>
                      <div className="cur-row__main">
                        <strong>
                          {c.name}{" "}
                          {now?.curation_id === c.id && <Badge tone="ok">Live now</Badge>}
                        </strong>
                        <small>{whenText(c)}</small>
                        <small>
                          {c.item_ids.length} {meta.noun} · priority {c.priority}
                        </small>
                      </div>
                      <Switch checked={c.is_active} label={`${c.name} on`} onChange={(on) => toggle(c, on)} />
                      <button type="button" className="btn btn-ghost adm-btn-sm" onClick={() => setEditing(c)}>
                        Edit
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="adm-state cur-empty">
                  No schedules yet.{" "}
                  <button type="button" className="adm-menu-link" onClick={() => setEditing({ kind })}>
                    Add one
                  </button>
                </p>
              )}
            </section>
          );
        })}

      {editing && (
        <CurationForm
          initial={editing}
          options={options}
          onClose={close}
          onSaved={async (row) => {
            const list = curations.some((x) => x.id === row.id)
              ? curations.map((x) => (x.id === row.id ? row : x))
              : [row, ...curations];
            setEditing(null);
            await refreshLive(list);
          }}
          onDeleted={async (id) => {
            setEditing(null);
            await refreshLive(curations.filter((x) => x.id !== id));
          }}
        />
      )}
    </>
  );
}
