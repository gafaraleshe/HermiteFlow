import {
  createClientSchema,
  updateClientSchema,
  clientIdSchema,
  createInvoiceSchema,
  updateInvoiceByIdSchema,
  recordPaymentSchema,
  paymentIdSchema,
  createRecurringSchema,
  updateRecurringSchema,
  publicInvoiceSchema,
  invoiceIdSchema,
  invoiceStatusSchema,
  listQuerySchema,
  invoiceListQuerySchema,
  sendInvoiceEmailSchema,
  createOrganizationSchema,
  updateOrganizationSchema,
  checkoutSchema,
  createApiKeySchema,
  apiKeyIdSchema,
  createBookingSchema,
  updateBookingStatusSchema,
  bookingIdSchema,
  bookingListQuerySchema,
  convertBookingSchema,
} from "@shared/validation";
import { systemRouter } from "./_core/systemRouter";
import {
  publicProcedure,
  protectedProcedure,
  writeProcedure,
  adminProcedure,
  router,
} from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { limitsFor } from "@shared/plans";
import { billingEnabled, createCheckout, createPortal } from "./billing";
import { invoiceUrl } from "./appUrl";
import { emailInvoice, loadForPdf, renderInvoice } from "./invoiceDelivery";
import { invoiceTotals } from "@shared/invoiceMath";
import { toCsv } from "./csv";
import { assertWithinPlan } from "./planLimits";
import * as db from "./db";

/** Convert a UTC millisecond timestamp to a Postgres `YYYY-MM-DD` date. */
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

// ─── Client Router ──────────────────────────────────────────────────────────

const clientRouter = router({
  list: protectedProcedure
    .input(listQuerySchema)
    .query(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const [items, total] = await Promise.all([
        db.getClients(org, input),
        db.getClientCount(org, input.search),
      ]);
      return { items, total, limit: input.limit, offset: input.offset };
    }),

  getById: protectedProcedure
    .input(clientIdSchema)
    .query(async ({ ctx, input }) => {
      const client = await db.getClientById(
        input.id,
        ctx.active.organizationId
      );
      if (!client)
        throw new TRPCError({ code: "NOT_FOUND", message: "Client not found" });
      return client;
    }),

  create: writeProcedure
    .input(createClientSchema)
    .mutation(async ({ ctx, input }) => {
      await assertWithinPlan(ctx.active.organizationId, "clients");
      return db.createClient(ctx.active.organizationId, input);
    }),

  update: writeProcedure
    .input(clientIdSchema.merge(updateClientSchema))
    .mutation(async ({ ctx, input }) => {
      const { id, ...data } = input;
      const org = ctx.active.organizationId;
      const existing = await db.getClientById(id, org);
      if (!existing)
        throw new TRPCError({ code: "NOT_FOUND", message: "Client not found" });
      return db.updateClient(id, org, data);
    }),

  delete: writeProcedure
    .input(clientIdSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const existing = await db.getClientById(input.id, org);
      if (!existing)
        throw new TRPCError({ code: "NOT_FOUND", message: "Client not found" });
      try {
        return await db.deleteClient(input.id, org);
      } catch (err) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: err instanceof Error ? err.message : "Cannot delete client",
        });
      }
    }),
});

// ─── Invoice helpers ────────────────────────────────────────────────────────

/** Refuse totals too large for the database before it does, with a reason. */
function assertStorable(
  items: Parameters<typeof invoiceTotals>[0],
  p: {
    vatRate: number;
    discountType?: "percent" | "amount" | null;
    discountValue?: number;
  }
) {
  const { subtotal, total } = invoiceTotals(items, {
    taxRate: p.vatRate,
    discountType: p.discountType,
    discountValue: p.discountValue,
  });
  if (Math.max(subtotal, total) > 999_999_999.99)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "That total is too large for one invoice.",
    });
}

/** Turn a refused payment into a message the person can act on. */
async function paymentErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof db.PaymentError)
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: err.message,
      });
    throw err;
  }
}

/**
 * Move an invoice by hand. "Overdue" and "sent" follow from the due date, so
 * asking for either just issues the invoice; "paid" records the balance.
 */
async function changeStatus(
  invoice: db.FullInvoice,
  org: string,
  to: "draft" | "sent" | "paid" | "overdue" | "void"
) {
  const refuse = (message: string) =>
    new TRPCError({ code: "PRECONDITION_FAILED", message });
  if (invoice.status === to) return invoice;
  if (invoice.status === "void")
    throw refuse("This invoice is void. Duplicate it to start again.");
  if (to === "paid")
    return paymentErrors(() => db.recordPayment(invoice.id, org));
  if (to === "sent" || to === "overdue") {
    if (invoice.status === "paid")
      throw refuse("Remove the payment to reopen this invoice.");
    if (invoice.status === "draft")
      await db.markInvoiceSent(invoice.id, org, { type: "marked_sent" });
    return db.getInvoiceById(invoice.id, org);
  }
  if (invoice.payments.length > 0)
    throw refuse("This invoice has payments against it. Remove them first.");
  if (to === "draft") return db.reopenInvoice(invoice.id, org);
  if (invoice.status === "draft")
    throw refuse("A draft can be deleted instead.");
  return db.voidInvoice(invoice.id, org);
}

// ─── Invoice Router ─────────────────────────────────────────────────────────

const invoiceRouter = router({
  list: protectedProcedure
    .input(invoiceListQuerySchema)
    .query(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const [items, total] = await Promise.all([
        db.getInvoices(org, input),
        db.getInvoiceCount(org, input.status, input.clientId, input.search),
      ]);
      return { items, total, limit: input.limit, offset: input.offset };
    }),

  getById: protectedProcedure
    .input(invoiceIdSchema)
    .query(async ({ ctx, input }) => {
      const invoice = await db.getInvoiceById(
        input.id,
        ctx.active.organizationId
      );
      if (!invoice)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Invoice not found",
        });
      return { ...invoice, url: invoiceUrl(invoice.publicToken) };
    }),

  events: protectedProcedure
    .input(invoiceIdSchema)
    .query(({ ctx, input }) =>
      db.getInvoiceEvents(input.id, ctx.active.organizationId)
    ),

  /** Things billed before, to fill in new lines. */
  suggestions: protectedProcedure.query(({ ctx }) =>
    db.getLineSuggestions(ctx.active.organizationId)
  ),

  create: writeProcedure
    .input(createInvoiceSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const client = await db.getClientById(input.clientId, org);
      if (!client)
        throw new TRPCError({ code: "NOT_FOUND", message: "Client not found" });

      await assertWithinPlan(org, "invoicesPerMonth");

      const { lineItems: items, ...inv } = input;
      const defaults = await db.getOrganization(org);
      const vatRate = inv.vatRate ?? Number(defaults.defaultVatRate);
      assertStorable(items, { ...inv, vatRate });
      return db.createInvoice(
        org,
        {
          clientId: inv.clientId,
          issueDate: toDate(inv.issueDate),
          dueDate: toDate(inv.dueDate),
          vatRate,
          currency: inv.currency ?? defaults.defaultCurrency,
          reference: inv.reference || null,
          discountType: inv.discountType,
          discountValue: inv.discountValue,
          remindersEnabled: inv.remindersEnabled,
          notes: inv.notes === undefined ? defaults.defaultNotes : inv.notes,
        },
        items
      );
    }),

  update: writeProcedure
    .input(updateInvoiceByIdSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const { id, lineItems: items, status: _status, ...data } = input;

      const existing = await db.getInvoiceById(id, org);
      if (!existing)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Invoice not found",
        });
      if (existing.status === "paid" || existing.status === "void") {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: `Cannot edit a ${existing.status} invoice`,
        });
      }
      if (existing.payments.length > 0) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "This invoice has payments against it. Remove them before editing.",
        });
      }
      if (items)
        assertStorable(items, {
          vatRate: data.vatRate ?? Number(existing.taxRate),
          discountType: data.discountType,
          discountValue: data.discountValue,
        });
      if (data.clientId) {
        const client = await db.getClientById(data.clientId, org);
        if (!client)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Client not found",
          });
      }

      return db.updateInvoice(
        id,
        org,
        {
          clientId: data.clientId,
          issueDate: data.issueDate ? toDate(data.issueDate) : undefined,
          dueDate: data.dueDate ? toDate(data.dueDate) : undefined,
          vatRate: data.vatRate,
          currency: data.currency,
          reference: data.reference,
          discountType: data.discountType,
          discountValue: data.discountValue,
          remindersEnabled: data.remindersEnabled,
          notes: data.notes,
        },
        items
      );
    }),

  updateStatus: writeProcedure
    .input(invoiceStatusSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const existing = await db.getInvoiceById(input.id, org);
      if (!existing)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Invoice not found",
        });
      return changeStatus(existing, org, input.status);
    }),

  /** Record money received: part of the balance, or all of it. */
  recordPayment: writeProcedure
    .input(recordPaymentSchema)
    .mutation(async ({ ctx, input }) => {
      const { invoiceId, ...payment } = input;
      return paymentErrors(() =>
        db.recordPayment(invoiceId, ctx.active.organizationId, payment)
      );
    }),

  deletePayment: writeProcedure
    .input(paymentIdSchema)
    .mutation(async ({ ctx, input }) => {
      const row = await db.deletePayment(input.id, ctx.active.organizationId);
      if (!row)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Payment not found",
        });
      return { success: true } as const;
    }),

  duplicate: writeProcedure
    .input(invoiceIdSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const { invoice } = await loadForPdf(input.id, org);
      await assertWithinPlan(org, "invoicesPerMonth");
      return db.duplicateInvoice(invoice, org);
    }),

  delete: writeProcedure
    .input(invoiceIdSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const existing = await db.getInvoiceById(input.id, org);
      if (!existing)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Invoice not found",
        });
      // Its number has been used, so the record has to stay.
      if (existing.status !== "draft") {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            existing.status === "paid"
              ? "Cannot delete a paid invoice"
              : "Only drafts can be deleted. Void this invoice instead.",
        });
      }
      return db.deleteInvoice(input.id, org);
    }),

  /** Every invoice as a spreadsheet, for an accountant. */
  exportCsv: protectedProcedure.mutation(async ({ ctx }) => {
    const rows = await db.getInvoices(ctx.active.organizationId, {
      limit: 20_000,
    });
    return {
      csv: toCsv([
        [
          "Number",
          "Status",
          "Issue date",
          "Due date",
          "Client",
          "Company",
          "Reference",
          "Currency",
          "Subtotal",
          "Discount",
          "VAT",
          "Total",
          "Paid",
          "Balance",
          "Paid on",
        ],
        ...rows.map(i => [
          i.number,
          i.status,
          i.issueDate,
          i.dueDate,
          i.clientName,
          i.clientCompany,
          i.reference,
          i.currency,
          i.subtotal,
          i.discountAmount,
          i.taxAmount,
          i.total,
          i.amountPaid,
          i.status === "void" || i.status === "draft" ? 0 : i.balance,
          i.paidAt?.toISOString().slice(0, 10),
        ]),
      ]),
    };
  }),

  /** The rendered PDF, base64-encoded. */
  generatePdf: protectedProcedure
    .input(invoiceIdSchema)
    .mutation(async ({ ctx, input }) => {
      const { invoice, org } = await loadForPdf(
        input.id,
        ctx.active.organizationId
      );
      const pdf = await renderInvoice(invoice, org);
      return {
        filename: pdf.filename,
        base64: pdf.content.toString("base64"),
      };
    }),

  sendEmail: writeProcedure
    .input(sendInvoiceEmailSchema)
    .mutation(async ({ ctx, input }) => {
      const { sentTo } = await emailInvoice(
        input.id,
        ctx.active.organizationId,
        input
      );
      return { success: true, sentTo };
    }),
});

// ─── Recurring Invoices Router ──────────────────────────────────────────────

const today = () => new Date().toISOString().slice(0, 10);

const recurringRouter = router({
  list: protectedProcedure.query(({ ctx }) =>
    db.getRecurring(ctx.active.organizationId)
  ),
  create: writeProcedure
    .input(createRecurringSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const { invoice } = await loadForPdf(input.invoiceId, org);
      if (input.nextRunDate <= today())
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Choose a first date after today.",
        });
      if (input.endDate && input.endDate < input.nextRunDate)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "The end date is before the first invoice.",
        });
      return db.createRecurring(invoice, org, input);
    }),
  update: writeProcedure
    .input(updateRecurringSchema)
    .mutation(async ({ ctx, input }) => {
      const { id, ...patch } = input;
      if (patch.nextRunDate && patch.nextRunDate <= today())
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Choose a date after today.",
        });
      const row = await db.updateRecurring(
        id,
        ctx.active.organizationId,
        patch
      );
      if (!row)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Repeating invoice not found",
        });
      return row;
    }),
  delete: writeProcedure
    .input(paymentIdSchema)
    .mutation(({ ctx, input }) =>
      db.deleteRecurring(input.id, ctx.active.organizationId)
    ),
});

// ─── Public Invoice Router ──────────────────────────────────────────────────
// What a client sees at /i/<token>. Return only what is printed on the invoice:
// no ids, internal dates or anything about the workspace.

async function publicInvoice(token: string) {
  const invoice = await db.getInvoiceByToken(token);
  if (!invoice)
    throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found" });
  return { invoice, org: await db.getOrganization(invoice.organizationId) };
}

const publicInvoiceRouter = router({
  get: publicProcedure.input(publicInvoiceSchema).query(async ({ input }) => {
    const { invoice: i, org } = await publicInvoice(input.token);
    return {
      seller: {
        name: org.name,
        address: org.address,
        billingEmail: org.billingEmail,
        vatNumber: org.vatNumber,
        logoUrl: org.logoUrl,
        paymentDetails: org.paymentDetails,
        paymentLinkUrl: org.paymentLinkUrl,
      },
      invoice: {
        number: i.number,
        status: i.status,
        currency: i.currency,
        issueDate: i.issueDate,
        dueDate: i.dueDate,
        reference: i.reference,
        taxRate: i.taxRate,
        discountType: i.discountType,
        discountValue: i.discountValue,
        amountPaid: i.amountPaid,
        balance: i.balance,
        total: i.total,
        notes: i.notes,
        clientName: i.clientName,
        clientEmail: i.clientEmail,
        clientCompany: i.clientCompany,
        clientAddressLine1: i.clientAddressLine1,
        clientAddressLine2: i.clientAddressLine2,
        clientCity: i.clientCity,
        clientPostcode: i.clientPostcode,
        clientCountry: i.clientCountry,
        lineItems: i.lineItems.map(li => ({
          description: li.description,
          quantity: li.quantity,
          unitPrice: li.unitPrice,
          taxRate: li.taxRate,
        })),
      },
    };
  }),
  viewed: publicProcedure
    .input(publicInvoiceSchema)
    .mutation(async ({ ctx, input }) => {
      // The sender checking their own invoice isn't the client reading it.
      const mine =
        ctx.active &&
        (await db.getInvoiceByToken(input.token))?.organizationId ===
          ctx.active.organizationId;
      if (!mine) await db.recordInvoiceView(input.token);
      return { success: true } as const;
    }),
  pdf: publicProcedure
    .input(publicInvoiceSchema)
    .mutation(async ({ input }) => {
      const { invoice, org } = await publicInvoice(input.token);
      const pdf = await renderInvoice(invoice, org);
      return {
        filename: pdf.filename,
        base64: pdf.content.toString("base64"),
      };
    }),
});

// ─── Dashboard Router ───────────────────────────────────────────────────────

const dashboardRouter = router({
  stats: protectedProcedure.query(async ({ ctx }) => {
    return db.getDashboardStats(ctx.active.organizationId);
  }),
  recentInvoices: protectedProcedure.query(async ({ ctx }) => {
    return db.getInvoices(ctx.active.organizationId, { limit: 5 });
  }),
  // Scoped to the caller's organization. The cross-tenant sweep lives on the
  // CRON_SECRET-gated job endpoint, not here.
  flagOverdue: writeProcedure.mutation(async ({ ctx }) => {
    const count = await db.flagOverdueInvoicesForOrg(ctx.active.organizationId);
    return { flagged: count };
  }),
});

// ─── Organization Router ──────────────────────────────────────────────────────

const orgRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    return db.getMemberships(ctx.user.id);
  }),
  create: protectedProcedure
    .input(createOrganizationSchema)
    .mutation(async ({ ctx, input }) => {
      return db.createOrganization(input.name, ctx.user.id);
    }),
  settings: protectedProcedure.query(async ({ ctx }) => {
    const org = await db.getOrganization(ctx.active.organizationId);
    return {
      name: org.name,
      billingEmail: org.billingEmail,
      address: org.address,
      vatNumber: org.vatNumber,
      paymentDetails: org.paymentDetails,
      defaultVatRate: Number(org.defaultVatRate),
      defaultCurrency: org.defaultCurrency,
      defaultNotes: org.defaultNotes,
      paymentLinkUrl: org.paymentLinkUrl,
      invoicePrefix: org.invoicePrefix,
      nextInvoiceSeq: org.invoiceSeq + 1,
      logoUrl: org.logoUrl,
      autoReminders: org.autoReminders,
      reminderDays: org.reminderDays,
    };
  }),
  updateSettings: adminProcedure
    .input(updateOrganizationSchema)
    .mutation(async ({ ctx, input }) => {
      await db.updateOrganization(ctx.active.organizationId, input);
      return { success: true } as const;
    }),
});

// ─── Billing Router ───────────────────────────────────────────────────────────

const billingRouter = router({
  /** Public: the pricing page asks whether Pro can be bought yet. */
  available: publicProcedure.query(() => ({ enabled: billingEnabled() })),

  status: protectedProcedure.query(async ({ ctx }) => {
    const orgId = ctx.active.organizationId;
    const [org, subscription, usage] = await Promise.all([
      db.getOrganization(orgId),
      db.getSubscription(orgId),
      db.getUsage(orgId),
    ]);
    return {
      enabled: billingEnabled(),
      plan: org.plan === "starter" ? ("starter" as const) : ("pro" as const),
      limits: billingEnabled()
        ? limitsFor(org.plan)
        : { clients: null, invoicesPerMonth: null },
      usage,
      subscription: subscription && {
        status: subscription.status,
        currentPeriodEnd: subscription.currentPeriodEnd,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      },
    };
  }),

  checkout: adminProcedure
    .input(checkoutSchema)
    .mutation(async ({ ctx, input }) => {
      const organizationId = ctx.active.organizationId;
      if (!billingEnabled())
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Pro isn't on sale yet.",
        });
      const current = await db.getSubscription(organizationId);
      if (current && db.isEntitled(current.status))
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "You're already on Pro. Use Manage subscription to change it.",
        });
      return {
        url: await createCheckout({
          organizationId,
          email: ctx.user.email,
          interval: input.interval,
        }),
      };
    }),

  portal: adminProcedure.mutation(async ({ ctx }) => {
    if (
      !billingEnabled() ||
      !(await db.getSubscription(ctx.active.organizationId))
    )
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "There's no subscription to manage.",
      });
    return { url: await createPortal(ctx.active.organizationId) };
  }),
});

// ─── API Keys Router ──────────────────────────────────────────────────────────
// Managed via the web session (owner/admin), NOT via an API key — this is the
// chicken-and-egg path that mints the keys the public REST API accepts.

const apiKeysRouter = router({
  list: adminProcedure.query(async ({ ctx }) => {
    return db.listApiKeys(ctx.active.organizationId);
  }),
  create: adminProcedure
    .input(createApiKeySchema)
    .mutation(async ({ ctx, input }) => {
      // Returns the plaintext key exactly once — the client must store it.
      return db.createApiKey(ctx.active.organizationId, input.name, {
        test: input.test,
        scopes: input.scopes,
      });
    }),
  revoke: adminProcedure
    .input(apiKeyIdSchema)
    .mutation(async ({ ctx, input }) => {
      const row = await db.revokeApiKey(ctx.active.organizationId, input.id);
      if (!row)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "API key not found",
        });
      return { success: true } as const;
    }),
});

// ─── Booking Router (CRM) ─────────────────────────────────────────────────────
// Bookings are enquiries captured from a booking site (e.g. SHOTBYGAFAR) or
// entered by hand. They can be auto-converted into invoices and emailed.

const bookingRouter = router({
  list: protectedProcedure
    .input(bookingListQuerySchema)
    .query(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const [items, total] = await Promise.all([
        db.getBookings(org, input),
        db.getBookingCount(org, input.status, input.search),
      ]);
      return { items, total, limit: input.limit, offset: input.offset };
    }),

  stats: protectedProcedure.query(async ({ ctx }) => {
    return db.getBookingStats(ctx.active.organizationId);
  }),

  getById: protectedProcedure
    .input(bookingIdSchema)
    .query(async ({ ctx, input }) => {
      const booking = await db.getBookingById(
        input.id,
        ctx.active.organizationId
      );
      if (!booking)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Booking not found",
        });
      return booking;
    }),

  create: writeProcedure
    .input(createBookingSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const { autoInvoice, autoSend, ...data } = input;
      const booking = await db.createBooking(org, data);

      let invoice = null;
      let emailed = false;
      let invoiceError: string | null = null;
      // Auto-raise an invoice when asked and a quoted amount is present.
      if ((autoInvoice || autoSend) && data.amount && data.amount > 0) {
        try {
          await assertWithinPlan(org, "invoicesPerMonth");
          invoice = await db.convertBookingToInvoice(booking.id, org, {
            amount: data.amount,
          });
        } catch (err) {
          // The enquiry is saved either way: never lose a customer's booking.
          console.error("[booking] auto-invoice failed:", err);
          invoiceError =
            err instanceof TRPCError
              ? err.message
              : "The invoice could not be created.";
        }
        if (autoSend && invoice) {
          try {
            await emailInvoice(invoice.id, org);
            emailed = true;
            await db.updateBookingStatus(booking.id, org, "quoted");
          } catch (err) {
            // Delivery is best-effort — the booking + invoice still persist.
            console.error("[booking] auto-send failed:", err);
          }
        }
      }

      const fresh = await db.getBookingById(booking.id, org);
      return { booking: fresh ?? booking, invoice, emailed, invoiceError };
    }),

  updateStatus: adminProcedure
    .input(updateBookingStatusSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const existing = await db.getBookingById(input.id, org);
      if (!existing)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Booking not found",
        });
      return db.updateBookingStatus(input.id, org, input.status);
    }),

  convertToInvoice: adminProcedure
    .input(convertBookingSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      await assertWithinPlan(org, "invoicesPerMonth");
      const booking = await db.getBookingById(input.id, org);
      if (!booking)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Booking not found",
        });
      if (booking.invoiceId)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "This booking already has an invoice.",
        });
      if (!(input.amount ?? Number(booking.amount ?? 0)))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Add an amount to turn this booking into an invoice.",
        });
      const invoice = await db.convertBookingToInvoice(input.id, org, {
        amount: input.amount,
      });
      // The invoice exists now, so a failed email is reported, not thrown:
      // throwing would invite a retry that raises a second invoice.
      let emailed = false;
      let emailError: string | null = null;
      if (input.send && invoice) {
        try {
          await emailInvoice(invoice.id, org);
          emailed = true;
        } catch (err) {
          emailError =
            err instanceof TRPCError ? err.message : "The email wasn't sent.";
        }
      }
      return { invoice, emailed, emailError };
    }),

  delete: adminProcedure
    .input(bookingIdSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const existing = await db.getBookingById(input.id, org);
      if (!existing)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Booking not found",
        });
      return db.deleteBooking(input.id, org);
    }),
});

// ─── App Router ─────────────────────────────────────────────────────────────

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(({ ctx }) => {
      // Valid Clerk session but the workspace couldn't be loaded — report the
      // real reason so the client can show it instead of spinning forever.
      if (ctx.user && !ctx.active && ctx.authError) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: `We couldn't load your workspace (${ctx.authError}). Please try again in a few minutes.`,
        });
      }
      if (!ctx.user || !ctx.active) return null;
      return {
        id: ctx.user.id,
        email: ctx.user.email,
        name: ctx.user.fullName,
        organizationId: ctx.active.organizationId,
        organizationName: ctx.active.organizationName,
        role: ctx.active.role,
      };
    }),
    // Sign-out is handled client-side via the Clerk SDK; this is a no-op
    // kept for API compatibility.
    logout: publicProcedure.mutation(() => {
      return { success: true } as const;
    }),
  }),
  organization: orgRouter,
  billing: billingRouter,
  clients: clientRouter,
  invoice: invoiceRouter,
  recurring: recurringRouter,
  publicInvoice: publicInvoiceRouter,
  booking: bookingRouter,
  dashboard: dashboardRouter,
  apiKeys: apiKeysRouter,
});

export type AppRouter = typeof appRouter;
