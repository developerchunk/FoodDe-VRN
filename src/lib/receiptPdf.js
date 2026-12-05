/* fontkit's shaper for Indic scripts (a Hindi name) expects Babel's runtime
   as a global; without it, drawing Devanagari throws. */
import "regenerator-runtime/runtime";
import { PDFDocument, degrees, popGraphicsState, pushGraphicsState, rgb, setCharacterSpacing } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import jost400 from "@fontsource/jost/files/jost-latin-400-normal.woff?url";
import jost500 from "@fontsource/jost/files/jost-latin-500-normal.woff?url";
import jost600 from "@fontsource/jost/files/jost-latin-600-normal.woff?url";
import fraunces600 from "@fontsource/fraunces/files/fraunces-latin-600-normal.woff?url";
import noto400 from "@fontsource/noto-sans/files/noto-sans-devanagari-400-normal.woff?url";
import noto600 from "@fontsource/noto-sans/files/noto-sans-devanagari-600-normal.woff?url";
import { formatDateTime, maskPhone, rupeesExact } from "../utils/format";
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
 * Receipts as a real PDF file: vector text, selectable and searchable, laid out
 * like the receipt page (ReceiptDoc) and worded by the same helpers.
 *
 * Text is set in the brand fonts, Jost and Fraunces. Neither has the rupee sign,
 * so any character they lack -- ₹, or a guest's name typed in Hindi -- is drawn
 * from Noto Sans instead, character by character.
 *
 * Loaded only when someone downloads a receipt: pdf-lib and the fonts never
 * reach the guest menu.
 */

// ------------------------------------------------------------------- colours
const hex = (h) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const C = {
  teal900: hex("#04322f"),
  teal800: hex("#075b55"),
  teal600: hex("#128c82"),
  gold: hex("#d99a2b"),
  goldSoft: hex("#faebcd"),
  ember: hex("#d95f3f"),
  veg: hex("#3f8a3f"),
  ink: hex("#17302e"),
  inkSoft: hex("#55645f"),
  inkFaint: hex("#8c9894"),
  cream: hex("#fbf7f0"),
  headBand: hex("#fdf9f0"),
  zebra: hex("#fdf9f1"),
  sandDeep: hex("#e9e1d4"),
  noteInk: hex("#6d4306"),
  white: rgb(1, 1, 1),
};

// --------------------------------------------------------------------- fonts
const FONT_URLS = { jost400, jost500, jost600, fraunces600, noto400, noto600 };
let fontBytes = null;
/* Fetched once per visit; every later download reuses them. */
function loadFontBytes() {
  fontBytes ??= Promise.all(
    Object.entries(FONT_URLS).map(async ([k, url]) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error("Could not load the receipt fonts. Please try again.");
      return [k, new Uint8Array(await res.arrayBuffer())];
    }),
  ).then(Object.fromEntries);
  fontBytes.catch(() => {
    fontBytes = null;
  });
  return fontBytes;
}

/** Each family is a list of faces, tried in order for every character. */
async function embedFamilies(doc) {
  doc.registerFontkit(fontkit);
  const bytes = await loadFontBytes();
  const face = async (k) => ({
    pdf: await doc.embedFont(bytes[k], { subset: true }),
    glyphs: fontkit.create(bytes[k]),
  });
  const [j4, j5, j6, f6, n4, n6] = await Promise.all(
    ["jost400", "jost500", "jost600", "fraunces600", "noto400", "noto600"].map(face),
  );
  return {
    regular: [j4, n4],
    medium: [j5, n4],
    bold: [j6, n6],
    display: [f6, n6],
  };
}

/* Spaces that toLocaleString and pasted text bring in, which the fonts lack. */
const tidy = (s) => String(s ?? "").replace(/[  -​  　]/g, " ");

/** Splits text into runs, each set in the first face that has its glyphs. */
function runs(text, family) {
  const out = [];
  for (const ch of tidy(text)) {
    const cp = ch.codePointAt(0);
    let f = family.find((x) => x.glyphs.hasGlyphForCodePoint(cp));
    let c = ch;
    if (!f) {
      f = family[0];
      c = "?";
    }
    const last = out[out.length - 1];
    /* A space keeps whatever run it falls in, so a line is not chopped up. */
    if (last && (last.face === f || ch === " ")) last.text += c;
    else out.push({ face: f, text: c });
  }
  return out;
}

function textWidth(text, family, size, tracking = 0) {
  const s = tidy(text);
  return (
    runs(s, family).reduce((w, r) => w + r.face.pdf.widthOfTextAtSize(r.text, size), 0) +
    tracking * Math.max(0, [...s].length - 1)
  );
}

/** Word-wraps to `max` points; a word too long for a line is broken. */
function wrap(text, family, size, max) {
  const lines = [];
  for (const para of tidy(text).split(/\n/)) {
    let line = "";
    for (const word of para.split(/ +/)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, family, size) <= max) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      let piece = "";
      for (const ch of word) {
        if (textWidth(piece + ch, family, size) > max && piece) {
          lines.push(piece);
          piece = "";
        }
        piece += ch;
      }
      line = piece;
    }
    lines.push(line);
  }
  return lines;
}

// -------------------------------------------------------------------- layout
const PAGE_W = 595.28; // A4, in points
const PAGE_H = 841.89;
const M = 48; // side margin
const RIGHT = PAGE_W - M;
const BOTTOM = 56; // keep clear of the page foot

/**
 * Draws on one page with `top` measured down from the top edge, the way the
 * receipt is read, rather than PDF's bottom-up y.
 */
class Pen {
  constructor(doc, fonts) {
    this.doc = doc;
    this.f = fonts;
  }
  page() {
    this.p = this.doc.addPage([PAGE_W, PAGE_H]);
    /* The Braj stripe, as on the receipt page. */
    const colours = [C.gold, C.teal600, C.ember];
    for (let x = 0, i = 0; x < PAGE_W; x += 20, i++)
      this.p.drawRectangle({ x, y: PAGE_H - 6, width: 20, height: 6, color: colours[i % 3] });
  }
  y(top) {
    return PAGE_H - top;
  }
  /** Draws one line; `top` is the baseline. Returns the width drawn. */
  text(str, { x, top, size = 10, font = "regular", color = C.ink, align = "left", tracking = 0, upper = false, opacity }) {
    const s = upper ? tidy(str).toUpperCase() : tidy(str);
    const fam = this.f[font];
    const w = textWidth(s, fam, size, tracking);
    let at = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    if (tracking) this.p.pushOperators(pushGraphicsState(), setCharacterSpacing(tracking));
    for (const r of runs(s, fam)) {
      this.p.drawText(r.text, { x: at, y: this.y(top), size, font: r.face.pdf, color, opacity });
      at += r.face.pdf.widthOfTextAtSize(r.text, size) + tracking * [...r.text].length;
    }
    if (tracking) this.p.pushOperators(popGraphicsState());
    return w;
  }
  /** Fills or outlines a box given by its top-left corner. */
  box(x, top, width, height, { fill, border, borderWidth = 1, radius = 0 }) {
    if (!radius) {
      this.p.drawRectangle({ x, y: this.y(top + height), width, height, color: fill, borderColor: border, borderWidth: border ? borderWidth : 0 });
      return;
    }
    const r = radius;
    const d = `M${r} 0 H${width - r} A${r} ${r} 0 0 1 ${width} ${r} V${height - r} A${r} ${r} 0 0 1 ${width - r} ${height} H${r} A${r} ${r} 0 0 1 0 ${height - r} V${r} A${r} ${r} 0 0 1 ${r} 0 Z`;
    this.p.drawSvgPath(d, { x, y: this.y(top), color: fill, borderColor: border, borderWidth: border ? borderWidth : 0 });
  }
  line(x1, x2, top, { color = C.sandDeep, width = 1, dashed = false } = {}) {
    this.p.drawLine({
      start: { x: x1, y: this.y(top) },
      end: { x: x2, y: this.y(top) },
      thickness: width,
      color,
      dashArray: dashed ? [3, 3] : undefined,
    });
  }
  vline(x, top1, top2) {
    this.p.drawLine({ start: { x, y: this.y(top1) }, end: { x, y: this.y(top2) }, thickness: 1, color: C.sandDeep });
  }
  /* The gold cloche in a teal disc, as on the receipt. */
  mark(cx, cy, d) {
    this.p.drawCircle({ x: cx, y: this.y(cy), size: d / 2, color: C.teal800 });
    const s = (d * 0.56) / 48;
    const x = cx - 24 * s;
    const y = this.y(cy - 18 * s + 1);
    const opts = { x, y, scale: s, color: C.goldSoft };
    this.p.drawSvgPath("M21 5.5 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0 Z", opts);
    this.p.drawSvgPath("M5 28 a19 19 0 0 1 38 0 Z", opts);
    this.p.drawSvgPath("M3.25 29.5 H44.75 a2.25 2.25 0 0 1 0 4.5 H3.25 a2.25 2.25 0 0 1 0 -4.5 Z", opts);
  }
  vegMark(x, top) {
    this.box(x, top, 9, 9, { border: C.veg, borderWidth: 1, radius: 1.8 });
    this.p.drawCircle({ x: x + 4.5, y: this.y(top + 4.5), size: 2.1, color: C.veg });
  }
}

/** A tilted outline stamp, PAID or UNPAID, as on the receipt page. */
function stamp(pen, label, colour, right, top) {
  const size = 10;
  const tracking = 2;
  const w = textWidth(label, pen.f.bold, size, tracking) + 24;
  const h = 24;
  const a = (8 * Math.PI) / 180; // anticlockwise, like the CSS -8deg
  const x = right - w;
  const y = pen.y(top + h);
  pen.p.drawRectangle({ x, y, width: w, height: h, borderColor: colour, borderWidth: 2, borderOpacity: 0.45, rotate: degrees(8) });
  /* The label sits in the box's own tilted frame. */
  const dx = 12;
  const dy = 8;
  const tx = x + dx * Math.cos(a) - dy * Math.sin(a);
  const ty = y + dx * Math.sin(a) + dy * Math.cos(a);
  pen.p.pushOperators(pushGraphicsState(), setCharacterSpacing(tracking));
  let at = 0;
  for (const r of runs(label, pen.f.bold)) {
    pen.p.drawText(r.text, {
      x: tx + at * Math.cos(a),
      y: ty + at * Math.sin(a),
      size,
      font: r.face.pdf,
      color: colour,
      opacity: 0.5,
      rotate: degrees(8),
    });
    at += r.face.pdf.widthOfTextAtSize(r.text, size) + tracking * [...r.text].length;
  }
  pen.p.pushOperators(popGraphicsState());
}

const COL = {
  item: M + 22,
  qty: 368, // centre
  rate: 462, // right edge
  amount: RIGHT, // right edge
};
const ITEM_W = 300 - 22;

function tableHead(pen, top) {
  pen.box(0, top, PAGE_W, 28, { fill: C.cream });
  pen.line(0, PAGE_W, top + 28);
  const o = { top: top + 17.5, size: 7.5, color: C.inkFaint, tracking: 1, upper: true, font: "medium" };
  pen.text("Item", { ...o, x: M });
  pen.text("Qty", { ...o, x: COL.qty, align: "center" });
  pen.text("Rate", { ...o, x: COL.rate, align: "right" });
  pen.text("Amount", { ...o, x: COL.amount, align: "right" });
  return top + 28;
}

/** A fresh page part-way through a receipt, headed so it is not orphaned. */
function continuation(pen, order) {
  pen.page();
  pen.text(`${SELLER.name} · Receipt ${order.order_no} (continued)`, {
    x: M,
    top: 40,
    size: 9,
    color: C.inkSoft,
  });
  return 56;
}

/** One order's receipt, starting on a new page of `pen`'s document. */
function drawReceipt(pen, order) {
  const items = order.items || [];
  const paid = receiptIsPaid(order);

  pen.page();

  // ---- head: the seller, as on the receipt page
  pen.box(0, 6, PAGE_W, 128, { fill: C.headBand });
  const brand = 25;
  const nameW = textWidth(SELLER.name, pen.f.display, brand);
  const markD = 38;
  const groupW = markD + 12 + nameW;
  const gx = PAGE_W / 2 - groupW / 2;
  pen.mark(gx + markD / 2, 52, markD);
  pen.text(SELLER.name, { x: gx + markD + 12, top: 61, size: brand, font: "display", color: C.teal900 });
  let top = 92;
  for (const l of wrap(SELLER.address, pen.f.regular, 9.5, 420)) {
    pen.text(l, { x: PAGE_W / 2, top, size: 9.5, color: C.inkSoft, align: "center" });
    top += 14;
  }
  pen.text(maskPhone(SELLER.phone), { x: PAGE_W / 2, top: top + 2, size: 9.5, color: C.inkSoft, align: "center" });
  stamp(pen, paid ? "PAID" : "UNPAID", paid ? C.veg : C.ember, RIGHT, 30);
  top = 134;
  pen.line(0, PAGE_W, top);

  // ---- meta band: four cells across
  const cells = [
    ["Receipt no.", order.order_no],
    ["Date", formatDateTime(order.created_at)],
    ["Payment", receiptPaymentLine(order)],
    ["Status", receiptStatusLine(order)],
  ];
  const cellW = PAGE_W / 4;
  const metaH = 58;
  pen.box(0, top, PAGE_W, metaH, { fill: C.cream });
  cells.forEach(([label, value], i) => {
    const x = i * cellW + (i === 0 ? M : 18);
    if (i) pen.vline(i * cellW, top, top + metaH);
    pen.text(label, { x, top: top + 20, size: 7.5, color: C.inkFaint, tracking: 1, upper: true, font: "medium" });
    const tone = i === 3 && order.status !== "pending_payment" ? C.veg : C.teal900;
    const lines = wrap(value, pen.f.medium, 10.5, cellW - (i === 0 ? M : 18) - 10);
    lines.slice(0, 2).forEach((l, n) =>
      pen.text(l, { x, top: top + 36 + n * 12, size: lines.length > 1 ? 9.5 : 10.5, font: "medium", color: tone }),
    );
  });
  top += metaH;
  pen.line(0, PAGE_W, top);

  // ---- billed to / delivered to
  const half = (RIGHT - M) / 2;
  const block = (x, label, lines) => {
    pen.text(label, { x, top: top + 26, size: 7.5, color: C.inkFaint, tracking: 1, upper: true, font: "medium" });
    let t = top + 44;
    for (const l of lines.flatMap((v) => wrap(v, pen.f.regular, 10.5, half - 16))) {
      pen.text(l, { x, top: t, size: 10.5 });
      t += 15.5;
    }
    return t;
  };
  const end = Math.max(
    block(M, "Billed to", [order.guest_name || "Guest", maskPhone(order.guest_phone)].filter(Boolean)),
    block(M + half, "Delivered to", [order.place_name, `Room ${order.room_number}`]),
  );
  top = end + 8;
  pen.line(M, RIGHT, top, { dashed: true });

  // ---- items
  top = tableHead(pen, top);
  items.forEach((l, i) => {
    const lines = wrap(l.name, pen.f.regular, 10.5, ITEM_W);
    const rowH = 18 + lines.length * 14;
    if (top + rowH > PAGE_H - BOTTOM) top = tableHead(pen, continuation(pen, order));
    if (i % 2) pen.box(0, top, PAGE_W, rowH, { fill: C.zebra });
    pen.vegMark(M, top + 11);
    lines.forEach((ln, n) => pen.text(ln, { x: COL.item, top: top + 19 + n * 14, size: 10.5 }));
    pen.text(String(l.qty), { x: COL.qty, top: top + 19, size: 10.5, align: "center" });
    pen.text(rupeesExact(l.unit_price_paise), { x: COL.rate, top: top + 19, size: 10.5, align: "right" });
    pen.text(rupeesExact(l.line_total_paise), { x: COL.amount, top: top + 19, size: 10.5, align: "right" });
    top += rowH;
    pen.line(M, RIGHT, top, { dashed: true });
  });

  // ---- totals, in a box on the right
  const rows = [["Item total", rupeesExact(order.subtotal_paise)]];
  if (order.discount_paise > 0) rows.push([`Coupon ${order.coupon_code ?? ""}`.trim(), `− ${rupeesExact(order.discount_paise)}`, C.veg]);
  rows.push(["Delivery", order.delivery_paise === 0 ? "Free" : rupeesExact(order.delivery_paise)]);
  if (order.packing_paise > 0) rows.push(["Packing", rupeesExact(order.packing_paise)]);
  rows.push([RECEIPT_TAX_LABEL, rupeesExact(order.tax_paise)]);
  const boxW = 250;
  const boxH = 18 + rows.length * 18 + 46;
  if (top + 20 + boxH > PAGE_H - BOTTOM) top = continuation(pen, order) - 20;
  top += 20;
  const bx = RIGHT - boxW;
  pen.box(bx, top, boxW, boxH, { fill: C.cream, border: C.sandDeep, radius: 9 });
  let t = top + 24;
  for (const [label, value, tone] of rows) {
    pen.text(label, { x: bx + 16, top: t, size: 10, color: tone ?? C.inkSoft });
    pen.text(value, { x: bx + boxW - 16, top: t, size: 10, color: tone ?? C.teal900, align: "right" });
    t += 18;
  }
  pen.line(bx + 16, bx + boxW - 16, t - 4, { color: C.teal900, width: 1.6 });
  pen.text(paid ? "Total paid" : "Total due", { x: bx + 16, top: t + 22, size: 11.5, font: "medium", color: C.teal900 });
  pen.text(rupeesExact(order.total_paise), { x: bx + boxW - 16, top: t + 24, size: 16, font: "bold", color: C.teal900, align: "right" });
  top += boxH;

  // ---- the guest's note
  if (order.note) {
    const lines = wrap(`Your note: “${order.note}”`, pen.f.regular, 10, RIGHT - M - 26);
    const h = 18 + lines.length * 14;
    if (top + 20 + h > PAGE_H - BOTTOM) top = continuation(pen, order) - 20;
    top += 20;
    pen.box(M, top, RIGHT - M, h, { fill: C.goldSoft, radius: 8 });
    lines.forEach((l, n) => {
      if (n === 0) {
        const w = pen.text("Your note:", { x: M + 13, top: top + 21, size: 10, font: "bold", color: C.noteInk });
        pen.text(l.slice("Your note:".length), { x: M + 13 + w, top: top + 21, size: 10, color: C.noteInk });
      } else pen.text(l, { x: M + 13, top: top + 21 + n * 14, size: 10, color: C.noteInk });
    });
    top += h;
  }

  // ---- foot
  const thanks = wrap(RECEIPT_THANKS, pen.f.regular, 9.5, 300);
  if (top + 40 + thanks.length * 14 + 40 > PAGE_H - BOTTOM) top = continuation(pen, order) - 20;
  top += 24;
  pen.line(M, RIGHT, top, { dashed: true });
  top += 24;
  for (const l of thanks) {
    pen.text(l, { x: PAGE_W / 2, top, size: 9.5, color: C.inkSoft, align: "center" });
    top += 14;
  }
  top += 4;
  pen.line(M + 80, RIGHT - 80, top);
  pen.text(RECEIPT_LEGAL, { x: PAGE_W / 2, top: top + 18, size: 8, color: C.inkFaint, align: "center" });
}

/**
 * One PDF holding a receipt for each order, each starting on a new page.
 * `orders` are shaped like get_receipt's row. Resolves to the file's bytes.
 */
export async function buildReceiptsPdf(orders, { title } = {}) {
  const doc = await PDFDocument.create();
  doc.setTitle(title ?? (orders.length === 1 ? `Receipt ${orders[0].order_no}` : "Receipts"));
  doc.setAuthor(SELLER.name);
  doc.setCreator(SELLER.name);
  doc.setProducer(SELLER.name);
  const pen = new Pen(doc, await embedFamilies(doc));
  for (const o of orders) drawReceipt(pen, o);
  return doc.save();
}

/** Hands the bytes to the browser as a download called `fileName`. */
export function saveFile(bytes, fileName) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  /* Long enough for the browser to have started saving it. */
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
