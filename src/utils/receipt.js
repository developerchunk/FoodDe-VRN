/**
 * The words a receipt uses, kept in one place so the receipt page and the PDF
 * download say exactly the same thing about an order.
 *
 * `order` is shaped like get_receipt's row: line items in `items`, every amount
 * in integer paise, and the room rather than a street address.
 */

const STATUS_LABEL = {
  pending_payment: "Awaiting payment",
  paid: "Paid",
  sent_to_kitchen: "With the kitchen",
  preparing: "Being prepared",
  out_for_delivery: "On its way",
  delivered: "Delivered",
  cancelled: "Cancelled",
  failed: "Failed",
};

/** Whether money has changed hands. A cash-on-delivery order is with the
    kitchens before it is paid, so its status says nothing about the money. */
export const receiptIsPaid = (order) => order.is_paid ?? order.status !== "pending_payment";

export function receiptPaymentLine(order) {
  const paid = receiptIsPaid(order);
  if (order.payment_method === "cod") {
    if (!paid) return "Cash on delivery";
    return order.collected_via === "cash" ? "Paid in cash" : "Paid online";
  }
  return paid ? "Paid" : "Not yet paid";
}

export function receiptStatusLine(order) {
  if (order.payment_method === "cod" && order.status === "paid") return "Confirmed";
  return STATUS_LABEL[order.status] ?? order.status;
}

export const RECEIPT_THANKS = "Thank you for eating with us. Any questions, WhatsApp us this receipt number.";
export const RECEIPT_LEGAL = "Not a valid tax invoice";
export const RECEIPT_TAX_LABEL = "CGST 2.5% + SGST 2.5%";
