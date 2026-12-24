import {
  createClientSchema,
  updateClientSchema,
  clientIdSchema,
  createInvoiceSchema,
  updateInvoiceSchema,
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
import { sendInvoiceEmail } from "./emailService";
import { MailNotConfiguredError } from "./mailer";
import { invoiceFilename, renderInvoicePdf } from "./pdfGenerator";
import { createThrottle } from "./throttle";
import * as db from "./db";

/** Convert a UTC millisecond timestamp to a Postgres `YYYY-MM-DD` date. */
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Free-plan limits. They only apply while Pro can actually be bought, so nobody
 * is ever stopped without a way to carry on.
 */
async function assertWithinPlan(
  orgId: string,
  adding: "clients" | "invoicesPerMonth"
) {
  if (!billingEnabled()) return;
  const org = await db.getOrganization(orgId);
  const limit = limitsFor(org.plan)[adding];
  if (limit === null) return;
  const usage = await db.getUsage(orgId);
  const used = adding === "clients" ? usage.clients : usage.invoicesThisMonth;
  if (used < limit) return;
  throw new TRPCError({
    code: "FORBIDDEN",
    message: `The free plan includes ${limit} ${adding === "clients" ? "clients" : "invoices a month"}. Upgrade to Pro in Settings → Billing for unlimited.`,
  });
}

// Anyone can open an account, so bound how much mail one workspace can send.
const mailThrottle = createThrottle({ max: 30, windowMs: 60 * 60_000 });

async function loadForPdf(invoiceId: string, orgId: string) {
  const invoice = await db.getInvoiceById(invoiceId, orgId);
  if (!invoice)
    throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found" });
  const org = await db.getOrganization(orgId);
  const pdf = {
    filename: invoiceFilename(invoice.number),
    content: await renderInvoicePdf(invoice, org),
  };
  return { invoice, org, pdf };
}

/** Email an invoice with its PDF attached, and mark a draft as sent. */
async function emailInvoice(
  invoiceId: string,
  orgId: string,
  opts: { to?: string; message?: string; reminder?: boolean } = {}
): Promise<{ sentTo: string }> {
  const { invoice, org, pdf } = await loadForPdf(invoiceId, orgId);
  const to = opts.to || invoice.clientEmail;
  if (!to)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "No recipient email address",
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
  if (mailThrottle(orgId))
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message:
        "You've sent a lot of email in the last hour. Please try again later.",
    });

  try {
    await sendInvoiceEmail({
      to,
      invoiceNumber: invoice.number,
      clientName: invoice.clientName || "Client",
      total: invoice.total,
      currency: invoice.currency,
      dueDate: invoice.dueDate,
      paid: invoice.status === "paid",
      sellerName: org.name,
      replyTo: org.billingEmail,
      paymentDetails: org.paymentDetails,
      message: opts.message,
      reminder: opts.reminder,
      pdf,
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
    await db.updateInvoiceStatus(invoiceId, orgId, "sent");
  return { sentTo: to };
}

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
      return invoice;
    }),

  create: writeProcedure
    .input(createInvoiceSchema)
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const client = await db.getClientById(input.clientId, org);
      if (!client)
        throw new TRPCError({ code: "NOT_FOUND", message: "Client not found" });

      await assertWithinPlan(org, "invoicesPerMonth");

      const { lineItems: items, ...inv } = input;
      const vatRate =
        inv.vatRate ?? Number((await db.getOrganization(org)).defaultVatRate);
      return db.createInvoice(
        org,
        {
          clientId: inv.clientId,
          issueDate: toDate(inv.issueDate),
          dueDate: toDate(inv.dueDate),
          vatRate,
          notes: inv.notes ?? null,
        },
        items
      );
    }),

  update: writeProcedure
    .input(invoiceIdSchema.merge(updateInvoiceSchema))
    .mutation(async ({ ctx, input }) => {
      const org = ctx.active.organizationId;
      const { id, lineItems: items, status: _status, ...data } = input;

      const existing = await db.getInvoiceById(id, org);
      if (!existing)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Invoice not found",
        });
      if (existing.status === "paid") {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Cannot edit a paid invoice",
        });
      }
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
          notes: data.notes ?? undefined,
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
      return db.updateInvoiceStatus(input.id, org, input.status);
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
      if (existing.status === "paid") {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Cannot delete a paid invoice",
        });
      }
      return db.deleteInvoice(input.id, org);
    }),

  /** The rendered PDF, base64-encoded. */
  generatePdf: protectedProcedure
    .input(invoiceIdSchema)
    .mutation(async ({ ctx, input }) => {
      const { pdf } = await loadForPdf(input.id, ctx.active.organizationId);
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
  booking: bookingRouter,
  dashboard: dashboardRouter,
  apiKeys: apiKeysRouter,
});

export type AppRouter = typeof appRouter;
