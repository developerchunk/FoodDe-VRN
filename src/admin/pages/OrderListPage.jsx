import { useEffect, useMemo, useState } from "react";
import { ORDER_STATUS_GROUPS, searchOrders } from "../api";
import { Badge, LoadState, PageHead } from "../ui";
import { useLoad, useNotice } from "../helpers";
import { maskPhone, rupees } from "../../utils/format";
import "./orderlist.css";

/**
 * Every order, for the super admin: find one by its number, and download the
 * receipt of one order or of many at once.
 *
 * A download is a PDF file saved straight to the computer: one receipt per
 * page, laid out and worded like the guest's own receipt (src/lib/receiptPdf).
 * Nothing here reaches a kitchen, a rider or a guest.
 */

const TZ = "Asia/Kolkata";
const PAGE = 50;

/* Midnight in Vrindavan, whatever timezone this browser is set to. */
function istMidnight(daysBack = 0) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  return new Date(Date.parse(`${today}T00:00:00+05:30`) - daysBack * 86400000);
}

const PERIODS = [
  { key: "today", label: "Today", since: () => istMidnight(0) },
  { key: "7", label: "Last 7 days", since: () => istMidnight(6) },
  { key: "30", label: "Last 30 days", since: () => istMidnight(29) },
  { key: "all", label: "All time", since: () => null },
];

const when = (iso) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

const payment = (o) => {
  if (o.payment_method === "credit") return "Breakfast · partner credit";
  if (o.payment_method !== "cod") return o.paid_at ? "Online" : "Not paid";
  if (!o.collected_at) return "Cash on delivery · due";
  return o.collected_via === "cash" ? "Cash on delivery · cash" : "Cash on delivery · online";
};

/** An order row, reshaped to what get_receipt returns, which the PDF reads. */
function toReceipt(o) {
  return {
    order_no: o.order_no,
    created_at: o.created_at,
    status: o.status,
    place_name: o.room?.place?.name ?? "",
    room_number: o.room?.room_number ?? "",
    guest_name: o.guest_name,
    guest_phone: o.guest_phone,
    note: o.note,
    payment_method: o.payment_method,
    collected_via: o.collected_via,
    is_paid: o.payment_method === "cod" ? o.collected_at != null : o.paid_at != null,
    subtotal_paise: o.subtotal_paise,
    discount_paise: o.discount_paise,
    coupon_code: o.coupon_code,
    delivery_paise: o.delivery_paise,
    packing_paise: o.packing_paise,
    tax_paise: o.tax_paise,
    total_paise: o.total_paise,
    items: [...(o.items ?? [])]
      .sort((a, b) => a.name_snapshot.localeCompare(b.name_snapshot))
      .map((i) => ({
        id: i.id,
        name: i.name_snapshot,
        qty: i.qty,
        unit_price_paise: i.unit_price_paise,
        line_total_paise: i.line_total_paise,
      })),
  };
}

/* "Receipt IRD-261201-K1P2.pdf", or "Receipts 12 orders 2026-12-06.pdf". */
function fileName(orders) {
  if (orders.length === 1) return `Receipt ${orders[0].order_no}.pdf`;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  return `Receipts ${orders.length} orders ${day}.pdf`;
}

async function loadPage({ search, period, group, offset }) {
  const since = PERIODS.find((p) => p.key === period).since();
  return searchOrders({
    search,
    sinceIso: since ? since.toISOString() : null,
    group,
    offset,
    limit: PAGE,
  });
}

export default function OrderListPage() {
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState("7");
  const [group, setGroup] = useState("all");
  const [more, setMore] = useState([]); // rows from "Load more", after the first page
  const [loadingMore, setLoadingMore] = useState(false);
  /* Kept by id across searches and filters, so a selection can be built up
     from several searches and downloaded together. */
  const [selected, setSelected] = useState(() => new Map());
  /* Which download is being prepared: an order id, or "selected". */
  const [saving, setSaving] = useState(null);
  const notify = useNotice();

  /* Search as the admin types, once they pause. */
  useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);

  const { data, error, loading, reload } = useLoad(async () => {
    setMore([]);
    return loadPage({ search, period, group, offset: 0 });
  }, [search, period, group]);

  const rows = useMemo(() => [...(data?.rows ?? []), ...more], [data, more]);
  const count = data?.count ?? 0;
  const searching = Boolean(search);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = await loadPage({ search, period, group, offset: rows.length });
      setMore((m) => [...m, ...next.rows]);
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setLoadingMore(false);
    }
  };

  const toggle = (o) =>
    setSelected((s) => {
      const next = new Map(s);
      if (next.has(o.id)) next.delete(o.id);
      else next.set(o.id, o);
      return next;
    });
  const allShown = rows.length > 0 && rows.every((o) => selected.has(o.id));
  const toggleShown = () =>
    setSelected((s) => {
      const next = new Map(s);
      if (allShown) rows.forEach((o) => next.delete(o.id));
      else rows.forEach((o) => next.set(o.id, o));
      return next;
    });

  /* pdf-lib and the fonts load on the first download, never with the page. */
  const download = async (orders, key) => {
    setSaving(key);
    try {
      const { buildReceiptsPdf, saveFile } = await import("../../lib/receiptPdf");
      const bytes = await buildReceiptsPdf(orders.map(toReceipt));
      saveFile(bytes, fileName(orders));
    } catch (e) {
      notify(e.message || "Could not make the PDF. Please try again.", "error");
    } finally {
      setSaving(null);
    }
  };

  /* Newest first in the PDF, as in the list. */
  const downloadSelected = () =>
    download(
      [...selected.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)),
      "selected",
    );

  const sub = loading && !data
    ? null
    : searching
      ? `${count} ${count === 1 ? "order matches" : "orders match"} “${search}”, across every date`
      : `${count} ${count === 1 ? "order" : "orders"}`;

  return (
    <>
      <PageHead title="Order list" sub={sub}>
        <button type="button" className="btn btn-ghost adm-btn-sm" onClick={reload}>
          {loading && data ? "Refreshing…" : "Refresh"}
        </button>
      </PageHead>

      <div className="adm-toolbar">
        <input
          type="search"
          className="input adm-ol-search"
          placeholder="Search by order ID, e.g. IRD-260925-K4P2"
          aria-label="Search by order ID"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
        <select
          className="input"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          aria-label="Period"
          disabled={searching}
          title={searching ? "A search looks across every date" : undefined}
        >
          {PERIODS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
        <select className="input" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Status">
          {Object.entries(ORDER_STATUS_GROUPS).map(([k, g]) => (
            <option key={k} value={k}>
              {g.label}
            </option>
          ))}
        </select>
      </div>

      {selected.size > 0 && (
        <div className="adm-ol-bar" role="region" aria-label="Selected orders">
          <span>
            <strong>{selected.size}</strong> {selected.size === 1 ? "order" : "orders"} selected
          </span>
          <button type="button" className="btn btn-ghost adm-btn-sm" onClick={() => setSelected(new Map())}>
            Clear
          </button>
          <button
            type="button"
            className="btn adm-btn-action adm-btn-sm"
            onClick={downloadSelected}
            disabled={Boolean(saving)}
          >
            {saving === "selected"
              ? "Preparing PDF…"
              : `Download ${selected.size === 1 ? "receipt" : `${selected.size} receipts`}`}
          </button>
        </div>
      )}

      <LoadState
        loading={loading && !data}
        error={error}
        onRetry={reload}
        empty={data && !rows.length}
        emptyText={searching ? `No order ID contains “${search}”.` : "No orders in this period."}
      />

      {rows.length > 0 && (
        <div className="adm-table-wrap adm-ol-wrap">
          <table className="adm-table adm-ol-table">
            <thead>
              <tr>
                <th className="adm-ol-check">
                  <input
                    type="checkbox"
                    checked={allShown}
                    onChange={toggleShown}
                    aria-label={allShown ? "Unselect every order shown" : "Select every order shown"}
                  />
                </th>
                <th>Order</th>
                <th>Delivered to</th>
                <th>Guest</th>
                <th>Payment</th>
                <th>Status</th>
                <th className="num">Total</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => {
                const on = selected.has(o.id);
                return (
                  <tr key={o.id} className={on ? "is-selected" : ""}>
                    <td className="adm-ol-check">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => toggle(o)}
                        aria-label={`Select order ${o.order_no}`}
                      />
                    </td>
                    <td className="adm-cell-main">
                      <strong className="adm-mono">{o.order_no}</strong>
                      <small>{when(o.created_at)}</small>
                    </td>
                    <td data-label="Delivered to">
                      {o.room?.place?.name ?? "Unknown"}
                      {o.room?.room_number && ` · Room ${o.room.room_number}`}
                    </td>
                    <td data-label="Guest">
                      <span>
                        {o.guest_name || "Guest"}
                        {o.guest_phone && <small className="adm-ol-phone">{maskPhone(o.guest_phone)}</small>}
                      </span>
                    </td>
                    <td data-label="Payment">{payment(o)}</td>
                    <td data-label="Status">
                      <Badge status={o.status} />
                    </td>
                    <td data-label="Total" className="num">
                      {rupees(o.total_paise)}
                    </td>
                    <td className="actions">
                      <a
                        className="btn btn-ghost adm-btn-sm"
                        href={`/receipt/${o.receipt_token}`}
                        target="_blank"
                        rel="noopener"
                      >
                        View
                      </a>
                      <button
                        type="button"
                        className="btn btn-ghost adm-btn-sm"
                        onClick={() => download([o], o.id)}
                        disabled={Boolean(saving)}
                      >
                        {saving === o.id ? "Preparing…" : "Download"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {rows.length > 0 && rows.length < count && (
        <div className="adm-ol-more">
          <span className="adm-muted">
            Showing {rows.length} of {count}
          </span>
          <button type="button" className="btn btn-ghost adm-btn-sm" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? "Loading…" : `Load ${Math.min(PAGE, count - rows.length)} more`}
          </button>
        </div>
      )}

    </>
  );
}
