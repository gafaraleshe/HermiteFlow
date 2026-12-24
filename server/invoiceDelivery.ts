/**
 * Rendering an invoice's PDF and emailing it. Shared by the app, the REST API,
 * booking conversion and the daily job.
 */
import { TRPCError } from "@trpc/server";
import { invoiceUrl } from "./appUrl";
import * as db from "./db";
import { sendInvoiceEmail } from "./emailService";
import { MailNotConfiguredError } from "./mailer";
import { invoiceFilename, renderInvoicePdf } from "./pdfGenerator";
import { createThrottle } from "./throttle";

// Anyone can open an account, so bound how much mail one workspace can send.
const mailThrottle = createThrottle({ max: 30, windowMs: 60 * 60_000 });

export async function renderInvoice(
  invoice: db.FullInvoice,
  org: Awaited<ReturnType<typeof db.getOrganization>>
) {
  return {
    filename: invoiceFilename(invoice.number),
    content: await renderInvoicePdf(invoice, org),
  };
}

export async function loadForPdf(invoiceId: string, orgId: string) {
  const invoice = await db.getInvoiceById(invoiceId, orgId);
  if (!invoice)
    throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found" });
  const org = await db.getOrganization(orgId);
  return { invoice, org };
}

/** Email an invoice with its PDF attached. A draft becomes sent. */
export async function emailInvoice(
  invoiceId: string,
  orgId: string,
  opts: {
    to?: string;
    message?: string;
    reminder?: boolean;
    /** Sent by the daily job, which logs its own reminders. */
    automatic?: boolean;
  } = {}
): Promise<{ sentTo: string }> {
  const { invoice, org } = await loadForPdf(invoiceId, orgId);
  const to = opts.to || invoice.clientEmail;
  if (!to)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "No recipient email address",
    });
  if (invoice.status === "void")
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "This invoice is void, so it can't be sent.",
    });
  if (
    opts.reminder &&
    invoice.status !== "sent" &&
    invoice.status !== "overdue"
  )
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "Reminders are for invoices that have been sent and not yet paid.",
    });
  if (!opts.automatic && mailThrottle(orgId))
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message:
        "You've sent a lot of email in the last hour. Please try again later.",
    });

  const paid = invoice.status === "paid";
  try {
    await sendInvoiceEmail({
      to,
      invoiceNumber: invoice.number,
      clientName: invoice.clientName || "Client",
      amount: paid ? invoice.total : invoice.balance,
      partPaid: !paid && Number(invoice.amountPaid) > 0,
      currency: invoice.currency,
      dueDate: invoice.dueDate,
      paid,
      sellerName: org.name,
      replyTo: org.billingEmail,
      paymentDetails: org.paymentDetails,
      viewUrl: invoiceUrl(invoice.publicToken),
      payUrl: org.paymentLinkUrl,
      message: opts.message,
      reminder: opts.reminder,
      pdf: await renderInvoice(invoice, org),
    });
  } catch (err) {
    console.error("[invoice] email failed:", err);
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message:
        err instanceof MailNotConfiguredError
          ? "The invoice wasn't sent: email isn't set up on this server yet. You can download the PDF and send it yourself."
          : "The invoice wasn't sent: the email service refused it. Please check the address and try again.",
    });
  }
  if (invoice.status === "draft")
    await db.markInvoiceSent(invoiceId, orgId, { type: "sent", detail: to });
  else if (!opts.automatic)
    await db.logInvoiceEvent(
      orgId,
      invoiceId,
      opts.reminder ? "reminder" : "sent",
      to
    );
  return { sentTo: to };
}
