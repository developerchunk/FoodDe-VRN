import { useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { useReceipt } from "../hooks/useReceipt";
import { rupees } from "../utils/format";
import { Cloche } from "../components/Icons";
import ReceiptDoc from "../components/ReceiptDoc";

export default function ReceiptPage() {
  const { id } = useParams();
  /* Where this receipt was opened from, so "Back" returns there instead of
     sending a guest to the menu and losing their order. */
  const from = useLocation().state?.from ?? null;
  const { order, loading } = useReceipt(id);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  /* The same PDF the admin downloads. pdf-lib and its fonts load on this tap,
     never with the menu. */
  const downloadPdf = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const { buildReceiptsPdf, saveFile } = await import("../lib/receiptPdf");
      saveFile(await buildReceiptsPdf([order]), `Receipt ${order.order_no}.pdf`);
    } catch {
      setSaveError("Could not make the PDF. Please try again, or use Print.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="wrap page page--narrow" id="main">
        <div className="empty-state card empty-state--page">
          <span className="spinner spinner--dark" aria-hidden="true" />
          <h1 className="section-title">Fetching your receipt…</h1>
        </div>
      </main>
    );
  }

  if (!order) {
    return (
      <main className="wrap page page--narrow" id="main">
        <div className="empty-state card empty-state--page">
          <Cloche size={42} />
          <h1 className="section-title">Receipt not found</h1>
          <p className="muted">
            Receipts are kept on this device.
          </p>
          <Link to={from ?? "/orders"} className="btn btn-primary">
            {from ? "Back to your order" : "Your orders"}
          </Link>
        </div>
      </main>
    );
  }

  /* A breakfast on the accommodation partner's credit: the guest paid nothing
     and is shown no amounts, so there is no receipt -- only the order. */
  if (order.payment_method === "credit") return <Navigate to={`/order/${id}`} replace />;

  /* get_receipt returns one flat row: line items in `items`, every amount in
     integer paise. ReceiptDoc draws it; this page only frames it. */
  const items = order.items || [];
  const shareText = encodeURIComponent(
    `In Room Dining — order ${order.order_no}\n` +
      `${order.place_name}, Room ${order.room_number}\n` +
      `${items.map((l) => `${l.qty} × ${l.name}`).join("\n")}\n` +
      `Total ${rupees(order.total_paise)}`,
  );

  return (
    <main className="wrap page page--narrow" id="main">
      <nav className="crumbs no-print" aria-label="Breadcrumb">
        <Link to="/menu">Menu</Link>
        <span aria-hidden="true">›</span>
        {/* `id` is the receipt token, which is also what /order/:id wants.
            order_no is for humans to read, never for a URL. */}
        <Link to={`/order/${id}`}>Order {order.order_no}</Link>
        <span aria-hidden="true">›</span>
        <span aria-current="page">Receipt</span>
      </nav>

      <div className="receipt-actions no-print">
        <h1 className="page__title">Receipt</h1>
        <div className="receipt-actions__buttons">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={downloadPdf}
            disabled={saving}
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
            </svg>
            {saving ? "Preparing PDF…" : "Download PDF"}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => window.print()}
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="M7 9V4h10v5M7 18H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" />
              <rect x="7" y="14" width="10" height="7" rx="1.2" />
            </svg>
            Print
          </button>
          <a
            className="btn btn-ghost"
            href={`https://wa.me/?text=${shareText}`}
            target="_blank"
            rel="noreferrer"
          >
            Share on WhatsApp
          </a>
        </div>
        {saveError && (
          <p className="field-error receipt-actions__error" role="alert">
            {saveError}
          </p>
        )}
      </div>

      <ReceiptDoc order={order} />

      {/* Back to whatever opened this, and one plain way out to the menu. */}
      <div className="receipt-back no-print">
        <Link to={from ?? "/orders"} className="btn btn-primary">
          {from ? "Back to your order" : "Your orders"}
        </Link>
        <Link to="/menu" className="btn btn-ghost">
          Menu
        </Link>
      </div>
    </main>
  );
}
