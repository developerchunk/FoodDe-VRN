import { rupeesExact, maskPhone, formatDateTime } from "../utils/format";
import { Cloche } from "./Icons";
import { SELLER } from "../utils/seller";
import {
  RECEIPT_LEGAL,
  RECEIPT_TAX_LABEL,
  RECEIPT_THANKS,
  receiptIsPaid,
  receiptPaymentLine,
  receiptStatusLine,
} from "../utils/receipt";

/**
 * The receipt itself, as the guest sees it. The admin's PDF download
 * (src/lib/receiptPdf) draws the same document from the same wording helpers
 * in utils/receipt, so the two can never disagree.
 *
 * `order` is shaped like get_receipt's row: line items in `items`, every amount
 * in integer paise, and the room rather than a street address.
 */
export default function ReceiptDoc({ order }) {
  const items = order.items || [];
  const paid = receiptIsPaid(order);
  const paymentLine = receiptPaymentLine(order);

  return (
    <article className="receipt" aria-label={`Receipt for order ${order.order_no}`}>
      <header className="receipt__head">
        <span
          className={`receipt__stamp ${paid ? "" : "receipt__stamp--unpaid"}`}
          aria-hidden="true"
        >
          {paid ? "Paid" : "Unpaid"}
        </span>
        <div className="receipt__brand">
          <span className="receipt__mark">
            <Cloche size={22} />
          </span>
          <div>
            <h2>{SELLER.name}</h2>
          </div>
        </div>
        <p className="receipt__addr">{SELLER.address}</p>
        <p className="receipt__addr">{maskPhone(SELLER.phone)}</p>
      </header>

      <div className="receipt__meta">
        <div>
          <small>Receipt no.</small>
          <strong>{order.order_no}</strong>
        </div>
        <div>
          <small>Date</small>
          <strong>{formatDateTime(order.created_at)}</strong>
        </div>
        <div>
          <small>Payment</small>
          <strong>{paymentLine}</strong>
        </div>
        <div>
          <small>Status</small>
          <strong className={order.status === "pending_payment" ? "" : "receipt__paid"}>
            {receiptStatusLine(order)}
          </strong>
        </div>
      </div>

      <div className="receipt__to">
        <div>
          <h3>Billed to</h3>
          <p>
            {order.guest_name}
            <br />
            {maskPhone(order.guest_phone)}
          </p>
        </div>
        <div>
          <h3>Delivered to</h3>
          <p>
            {order.place_name}
            <br />
            Room {order.room_number}
          </p>
        </div>
      </div>

      <table className="receipt__table">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col" className="ta-c">
              Qty
            </th>
            <th scope="col" className="ta-r">
              Rate
            </th>
            <th scope="col" className="ta-r">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((l) => (
            <tr key={l.id}>
              <td>
                <span className="receipt__item">
                  <span className="veg-mark" aria-hidden="true" />
                  <span>{l.name}</span>
                </span>
              </td>
              <td className="ta-c">{l.qty}</td>
              <td className="ta-r rupee">{rupeesExact(l.unit_price_paise)}</td>
              <td className="ta-r rupee">{rupeesExact(l.line_total_paise)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="receipt__totals">
        <div>
          <dt>Item total</dt>
          <dd className="rupee">{rupeesExact(order.subtotal_paise)}</dd>
        </div>
        {order.discount_paise > 0 && (
          <div className="receipt__save">
            <dt>Coupon {order.coupon_code}</dt>
            <dd className="rupee">− {rupeesExact(order.discount_paise)}</dd>
          </div>
        )}
        <div>
          <dt>Delivery</dt>
          <dd className="rupee">
            {order.delivery_paise === 0 ? "Free" : rupeesExact(order.delivery_paise)}
          </dd>
        </div>
        {order.packing_paise > 0 && (
          <div>
            <dt>Packing</dt>
            <dd className="rupee">{rupeesExact(order.packing_paise)}</dd>
          </div>
        )}
        <div>
          <dt>{RECEIPT_TAX_LABEL}</dt>
          <dd className="rupee">{rupeesExact(order.tax_paise)}</dd>
        </div>
        <div className="receipt__grand">
          <dt>{paid ? "Total paid" : "Total due"}</dt>
          <dd className="rupee">{rupeesExact(order.total_paise)}</dd>
        </div>
      </dl>

      {order.note && (
        <p className="receipt__note">
          <strong>Your note:</strong> “{order.note}”
        </p>
      )}

      <footer className="receipt__foot">
        <p>{RECEIPT_THANKS}</p>
        <p className="receipt__legal">{RECEIPT_LEGAL}</p>
      </footer>
    </article>
  );
}
