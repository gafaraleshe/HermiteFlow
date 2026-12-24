import { escapeHtml, sendMail } from "./mailer";
import { formatDate, formatMoney } from "./pdfGenerator";

export interface InvoiceEmail {
  to: string;
  invoiceNumber: string;
  clientName: string;
  /** What is still owed, or the full total once paid. */
  amount: string | number;
  /** Some of the invoice has been paid already. */
  partPaid?: boolean;
  currency: string;
  dueDate: string | Date;
  /** Already settled: sent for the client's records. */
  paid?: boolean;
  /** The business sending the invoice. */
  sellerName: string;
  replyTo?: string | null;
  paymentDetails?: string | null;
  /** The client's online copy. */
  viewUrl?: string | null;
  /** Their page to pay on, when the seller has one. */
  payUrl?: string | null;
  message?: string;
  /** A follow-up on an invoice the client already has. */
  reminder?: boolean;
  pdf: { filename: string; content: Buffer };
}

export function buildInvoiceEmail(p: InvoiceEmail) {
  const amount = formatMoney(p.amount, p.currency);
  const due = formatDate(p.dueDate);
  const late = new Date(p.dueDate).getTime() < Date.now() - 86_400_000;
  const intro =
    p.message?.trim() ||
    (p.reminder
      ? `A quick reminder that invoice ${p.invoiceNumber} for ${amount} ${late ? "was" : "is"} due on ${due}. If you've already paid, please ignore this.`
      : p.paid
        ? `Thank you for your payment. Invoice ${p.invoiceNumber} is attached for your records.`
        : `Please find invoice ${p.invoiceNumber} attached. A summary is below.`);
  const totalLabel = p.paid
    ? "Paid"
    : p.partPaid
      ? "Still to pay"
      : "Amount due";
  const howToPay = p.paid ? null : p.paymentDetails;
  const row = (label: string, value: string) =>
    `<tr><td style="padding:8px 0;font-size:14px;color:#6b7280">${label}</td><td style="padding:8px 0;font-size:14px;color:#111827;font-weight:600;text-align:right">${escapeHtml(value)}</td></tr>`;

  const button = (href: string, label: string, solid: boolean) =>
    `<a href="${escapeHtml(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 20px;border-radius:6px;border:1px solid #0b7f72;font-size:14px;font-weight:600;text-decoration:none;${solid ? "background:#0b7f72;color:#ffffff" : "color:#0b7f72"}">${label}</a>`;
  const pay = p.paid ? null : p.payUrl;
  const buttons =
    pay || p.viewUrl
      ? `<div style="margin:0 0 16px">${pay ? button(pay, "Pay now", true) : ""}${p.viewUrl ? button(p.viewUrl, "View invoice", !pay) : ""}</div>`
      : "";

  return {
    subject: p.reminder
      ? `Reminder: invoice ${p.invoiceNumber} from ${p.sellerName}, ${amount}`
      : p.paid
        ? `Paid invoice ${p.invoiceNumber} from ${p.sellerName}`
        : `Invoice ${p.invoiceNumber} from ${p.sellerName}, ${amount} due ${due}`,
    text: [
      `Dear ${p.clientName},`,
      intro,
      `Invoice: ${p.invoiceNumber}\n${totalLabel}: ${amount}\nDue date: ${due}`,
      p.viewUrl ? `View it online: ${p.viewUrl}` : "",
      !p.paid && p.payUrl ? `Pay online: ${p.payUrl}` : "",
      howToPay ? `How to pay:\n${howToPay}` : "",
      p.sellerName,
    ]
      .filter(Boolean)
      .join("\n\n"),
    html: `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;background:#f3f4f6;font-family:Helvetica,Arial,sans-serif">
<div style="max-width:600px;margin:0 auto;padding:40px 20px"><div style="background:#fff;border-radius:12px;padding:36px">
<h1 style="font-size:20px;color:#111827;margin:0 0 24px">${escapeHtml(p.sellerName)}</h1>
<p style="font-size:15px;color:#374151;line-height:1.6">Dear ${escapeHtml(p.clientName)},</p>
<p style="font-size:15px;color:#374151;line-height:1.6;white-space:pre-wrap">${escapeHtml(intro)}</p>
<table style="width:100%;border-collapse:collapse;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;margin:24px 0">
${row("Invoice", p.invoiceNumber)}${row(totalLabel, amount)}${row("Due date", due)}</table>
${buttons}${howToPay ? `<h2 style="font-size:14px;color:#111827;margin:0 0 8px">How to pay</h2><p style="font-size:14px;color:#374151;line-height:1.6;white-space:pre-wrap;margin:0 0 24px">${escapeHtml(howToPay)}</p>` : ""}
<p style="font-size:13px;color:#6b7280;margin:0">The invoice is attached as a PDF.${p.replyTo ? " Questions? Just reply to this email." : ""}</p>
</div><p style="font-size:12px;color:#9ca3af;text-align:center">Sent with HermiteFlow</p></div></body></html>`,
  };
}

export async function sendInvoiceEmail(p: InvoiceEmail): Promise<void> {
  await sendMail({
    ...buildInvoiceEmail(p),
    to: p.to,
    fromName: `${p.sellerName} via HermiteFlow`,
    replyTo: p.replyTo,
    attachments: [p.pdf],
  });
}
