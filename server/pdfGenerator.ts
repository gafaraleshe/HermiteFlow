/**
 * Renders an invoice as a real PDF, in memory. Nothing is uploaded: the file is
 * attached to the invoice email or streamed to the person who asked for it.
 *
 * The standalone build of pdfkit has its font metrics inlined, so it works in
 * a serverless bundle with no data files to trace.
 */
// @ts-expect-error — the standalone build ships no type declarations.
import PDFDocumentImpl from "pdfkit/js/pdfkit.standalone.js";
import type PDFKit from "pdfkit";
import { balanceDue, invoiceTotals } from "../shared/invoiceMath";

const PDFDocument = PDFDocumentImpl as unknown as typeof PDFKit;

export interface InvoiceForPdf {
  number: string;
  status: string;
  currency: string;
  issueDate: string;
  dueDate: string;
  subtotal: string;
  taxRate: string;
  taxAmount: string;
  total: string;
  reference?: string | null;
  discountType?: "percent" | "amount" | null;
  discountValue?: string;
  amountPaid?: string;
  notes?: string | null;
  clientName?: string | null;
  clientEmail?: string | null;
  clientCompany?: string | null;
  clientAddressLine1?: string | null;
  clientAddressLine2?: string | null;
  clientCity?: string | null;
  clientPostcode?: string | null;
  clientCountry?: string | null;
  lineItems: {
    description: string;
    quantity: string;
    unitPrice: string;
    amount: string;
    taxRate?: string | null;
  }[];
}

export interface Seller {
  name: string;
  address?: string | null;
  billingEmail?: string | null;
  vatNumber?: string | null;
  paymentDetails?: string | null;
  paymentLinkUrl?: string | null;
  /** data:image/png or data:image/jpeg */
  logoUrl?: string | null;
}

export function formatMoney(value: string | number, currency = "GBP"): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(
    Number(value)
  );
}

export function formatDate(date: string | Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(date));
}

const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";

/**
 * The PDF's built-in Helvetica covers Western European characters. Anything
 * else falls back to its unaccented letter (Ọ → O) instead of printing garbage.
 */
export function printable(text: string): string {
  return Array.from(text.normalize("NFC"))
    .map(ch => {
      const ok = (c: string) =>
        c === "\n" ||
        /[\x20-\x7e\xa0-\xff]/.test(c) ||
        WIN_ANSI_EXTRA.includes(c);
      if (ok(ch)) return ch;
      if (/\s/.test(ch)) return " ";
      const base = ch.normalize("NFD").replace(/\p{M}/gu, "");
      if (base && Array.from(base).every(ok)) return base;
      return /\p{M}/u.test(ch) ? "" : "?";
    })
    .join("");
}

export const invoiceFilename = (number: string) =>
  `${number.replace(/[^\w.-]+/g, "-")}.pdf`;

const INK = "#111827";
const BODY = "#374151";
const MUTED = "#6b7280";
const RULE = "#e5e7eb";

export function renderInvoicePdf(
  invoice: InvoiceForPdf,
  seller: Seller
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 50,
      info: {
        Title: `Invoice ${invoice.number}`,
        Author: printable(seller.name),
      },
    });
    const chunks: Uint8Array[] = [];
    doc.on("data", (c: Uint8Array) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const money = (v: string | number) =>
      printable(formatMoney(v, invoice.currency));
    const L = 50;
    const R = doc.page.width - 50;
    const W = R - L;
    const bottom = () => doc.page.height - 60;
    const text = (
      s: string,
      x: number,
      y: number,
      o: PDFKit.Mixins.TextOptions & {
        size?: number;
        color?: string;
        bold?: boolean;
      } = {}
    ) => {
      const { size = 10, color = BODY, bold = false, ...rest } = o;
      doc
        .font(bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(size)
        .fillColor(color)
        .text(printable(s), x, y, { lineGap: 2, ...rest });
      return doc.y;
    };
    const rule = (y: number, color = RULE) =>
      doc.moveTo(L, y).lineTo(R, y).lineWidth(1).strokeColor(color).stroke();

    // Header: seller on the left, invoice number on the right.
    const half = W / 2 - 15;
    const rightX = L + W / 2 + 15;
    let top = 50;
    if (seller.logoUrl?.startsWith("data:image/")) {
      try {
        // As a data URL: this build of pdfkit doesn't recognise Node's Buffer.
        doc.image(seller.logoUrl, L, 45, { fit: [160, 60] });
        top = 116;
      } catch {
        // An unreadable logo must not stop an invoice going out.
        console.warn("[pdf] the logo could not be drawn");
      }
    }
    let leftY = text(seller.name, L, top, {
      size: 18,
      color: INK,
      bold: true,
      width: half,
    });
    const sellerLines = [
      seller.address,
      seller.billingEmail,
      seller.vatNumber ? `VAT no. ${seller.vatNumber}` : null,
    ].filter(Boolean) as string[];
    if (sellerLines.length)
      leftY = text(sellerLines.join("\n"), L, leftY + 4, { width: half });
    let rightY = text("INVOICE", rightX, 50, {
      size: 10,
      color: MUTED,
      width: half,
      align: "right",
    });
    rightY = text(invoice.number, rightX, rightY + 2, {
      size: 16,
      color: INK,
      bold: true,
      width: half,
      align: "right",
    });
    if (invoice.status === "void")
      rightY = text("VOID", rightX, rightY + 2, {
        size: 11,
        color: "#b91c1c",
        bold: true,
        width: half,
        align: "right",
      });
    if (invoice.status === "paid")
      rightY = text("PAID", rightX, rightY + 2, {
        size: 11,
        color: "#047857",
        bold: true,
        width: half,
        align: "right",
      });

    // Bill to, and dates.
    let y = Math.max(leftY, rightY) + 24;
    rule(y);
    y += 16;
    text("BILL TO", L, y, { size: 8, color: MUTED });
    const billTo = [
      invoice.clientCompany,
      invoice.clientAddressLine1,
      invoice.clientAddressLine2,
      [invoice.clientCity, invoice.clientPostcode].filter(Boolean).join(" "),
      invoice.clientCountry,
      invoice.clientEmail,
    ].filter(Boolean) as string[];
    let billY = text(invoice.clientName || "Client", L, y + 14, {
      color: INK,
      bold: true,
      width: half,
    });
    if (billTo.length)
      billY = text(billTo.join("\n"), L, billY + 1, { width: half });
    let dateY = y;
    for (const [label, value] of [
      ["Issue date", formatDate(invoice.issueDate)],
      ["Due date", formatDate(invoice.dueDate)],
      ...(invoice.reference ? [["Your reference", invoice.reference]] : []),
    ]) {
      text(label, rightX, dateY, { color: MUTED });
      dateY =
        text(value, rightX + 80, dateY, {
          color: INK,
          width: half - 80,
          align: "right",
        }) + 4;
    }
    y = Math.max(billY, dateY) + 24;

    // Line items.
    const cols = { qty: R - 250, price: R - 185, amount: R - 90 };
    const head = () => {
      text("DESCRIPTION", L, y, { size: 8, color: MUTED });
      text("QTY", cols.qty, y, {
        size: 8,
        color: MUTED,
        width: 50,
        align: "right",
      });
      text("UNIT PRICE", cols.price, y, {
        size: 8,
        color: MUTED,
        width: 85,
        align: "right",
      });
      text("AMOUNT", cols.amount, y, {
        size: 8,
        color: MUTED,
        width: 90,
        align: "right",
      });
      y += 15;
      rule(y, INK);
      y += 9;
    };
    head();
    for (const item of invoice.lineItems) {
      const descWidth = cols.qty - L - 10;
      doc.font("Helvetica").fontSize(10);
      const h = doc.heightOfString(printable(item.description), {
        width: descWidth,
        lineGap: 2,
      });
      if (y + h > bottom()) {
        doc.addPage();
        y = 50;
        head();
      }
      text(item.description, L, y, { color: INK, width: descWidth });
      text(String(Number(item.quantity)), cols.qty, y, {
        width: 50,
        align: "right",
      });
      text(money(item.unitPrice), cols.price, y, { width: 85, align: "right" });
      text(money(item.amount), cols.amount, y, {
        color: INK,
        width: 90,
        align: "right",
      });
      y += h + 8;
      rule(y);
      y += 9;
    }

    // Totals.
    const sums = invoiceTotals(
      invoice.lineItems.map(li => ({
        quantity: Number(li.quantity),
        unitPrice: Number(li.unitPrice),
        taxRate: li.taxRate == null ? null : Number(li.taxRate),
      })),
      {
        taxRate: Number(invoice.taxRate),
        discountType: invoice.discountType,
        discountValue: Number(invoice.discountValue ?? 0),
      }
    );
    const taxLines = sums.taxes.filter(t => t.rate > 0);
    const paidSoFar = Number(invoice.amountPaid ?? 0);
    if (y + 110 + taxLines.length * 18 > bottom()) {
      doc.addPage();
      y = 50;
    }
    y += 6;
    const total = (label: string, value: string, strong = false) => {
      const o = {
        size: strong ? 13 : 10,
        color: strong ? INK : BODY,
        bold: strong,
      };
      text(label, R - 230, y, o);
      text(value, R - 130, y, { ...o, width: 130, align: "right" });
      y += strong ? 24 : 18;
    };
    total("Subtotal", money(invoice.subtotal));
    if (sums.discountAmount > 0)
      total(
        invoice.discountType === "percent"
          ? `Discount (${Number(invoice.discountValue)}%)`
          : "Discount",
        `-${money(sums.discountAmount)}`
      );
    // With more than one rate, UK invoices must show the net amount at each.
    for (const t of taxLines)
      total(
        sums.taxes.length > 1
          ? `VAT ${t.rate}% on ${money(t.net)}`
          : `VAT (${t.rate}%)`,
        money(t.tax)
      );
    const partPaid = invoice.status !== "paid" && paidSoFar > 0;
    if (partPaid) {
      total("Total", money(invoice.total));
      total("Paid so far", `-${money(paidSoFar)}`);
    }
    doc
      .moveTo(R - 230, y)
      .lineTo(R, y)
      .lineWidth(1)
      .strokeColor(INK)
      .stroke();
    y += 9;
    total(
      invoice.status === "paid" ? "Total paid" : "Total due",
      money(partPaid ? balanceDue(invoice.total, paidSoFar) : invoice.total),
      true
    );

    // Payment details and notes flow, and may continue onto another page.
    for (const [label, value] of [
      [
        "HOW TO PAY",
        invoice.status === "paid" || invoice.status === "void"
          ? null
          : [
              seller.paymentDetails,
              seller.paymentLinkUrl && `Pay online: ${seller.paymentLinkUrl}`,
            ]
              .filter(Boolean)
              .join("\n\n"),
      ],
      ["NOTES", invoice.notes],
    ] as const) {
      if (!value?.trim()) continue;
      if (y + 60 > bottom()) {
        doc.addPage();
        y = 50;
      }
      y += 10;
      text(label, L, y, { size: 8, color: MUTED });
      y = text(value, L, y + 14, { width: W }) + 6;
    }
    doc.end();
  });
}
