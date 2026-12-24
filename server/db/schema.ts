/**
 * HermiteFlow — multi-tenant Postgres schema (Supabase).
 *
 * This is the Phase 1 data model from docs/PRODUCT_PLAN.md. Every tenant row is
 * owned by an `organization`; access is scoped by membership and backstopped by
 * Row-Level Security (see drizzle/pg/policies.sql). Money is stored as
 * numeric(14,2) with an explicit ISO-4217 currency — never floats.
 *
 * `users.id` holds the Clerk user id (e.g. "user_2ab…"), so it is a varchar
 * rather than a uuid.
 */
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  varchar,
  timestamp,
  numeric,
  integer,
  boolean,
  jsonb,
  date,
  index,
  uniqueIndex,
  primaryKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/* ── enums ──────────────────────────────────────────────────────────────── */
export const memberRole = pgEnum("member_role", [
  "owner",
  "admin",
  "member",
  "viewer",
]);
export const planTier = pgEnum("plan_tier", ["starter", "pro", "business"]);
export const invoiceStatus = pgEnum("invoice_status", [
  "draft",
  "sent",
  "paid",
  "overdue",
  "void",
]);
export const subscriptionStatus = pgEnum("subscription_status", [
  "active",
  "trialing",
  "past_due",
  "canceled",
  "incomplete",
]);
export const paymentStatus = pgEnum("payment_status", [
  "pending",
  "succeeded",
  "failed",
  "refunded",
]);
export const bookingStatus = pgEnum("booking_status", [
  "new",
  "contacted",
  "quoted",
  "confirmed",
  "completed",
  "cancelled",
]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
};

/* ── users (mirror of the Clerk user directory) ─────────────────────────── */
export const users = pgTable("users", {
  id: varchar("id", { length: 255 }).primaryKey(), // = Clerk user id
  email: varchar("email", { length: 320 }).notNull(),
  fullName: text("full_name"),
  avatarUrl: text("avatar_url"),
  ...timestamps,
});

/* ── organizations ──────────────────────────────────────────────────────── */
export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 255 }).notNull(),
    slug: varchar("slug", { length: 80 }).notNull(),
    plan: planTier("plan").default("starter").notNull(),
    billingEmail: varchar("billing_email", { length: 320 }),
    logoUrl: text("logo_url"),
    defaultCurrency: varchar("default_currency", { length: 3 })
      .default("GBP")
      .notNull(),
    defaultVatRate: numeric("default_vat_rate", { precision: 5, scale: 2 })
      .default("20.00")
      .notNull(),
    // Printed on invoices: who is billing, and how to pay them.
    address: text("address"),
    vatNumber: varchar("vat_number", { length: 32 }),
    paymentDetails: text("payment_details"),
    // Where clients can pay online, e.g. a Stripe, PayPal or bank payment page.
    paymentLinkUrl: text("payment_link_url"),
    // Copied onto each new invoice.
    defaultNotes: text("default_notes"),
    invoicePrefix: varchar("invoice_prefix", { length: 12 })
      .default("INV")
      .notNull(),
    // Automatic reminders: off unless switched on. Days are relative to the due
    // date, so -3 is three days before it.
    autoReminders: boolean("auto_reminders").default(false).notNull(),
    reminderDays: jsonb("reminder_days")
      .$type<number[]>()
      .default([-3, 3, 10])
      .notNull(),
    // running counter used to mint sequential invoice numbers per org
    invoiceSeq: integer("invoice_seq").default(0).notNull(),
    ...timestamps,
  },
  t => [uniqueIndex("organizations_slug_idx").on(t.slug)]
);

/* ── memberships (user ↔ organization, with role) ───────────────────────── */
export const memberships = pgTable(
  "memberships",
  {
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").default("member").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  t => [
    primaryKey({ columns: [t.organizationId, t.userId] }),
    index("memberships_user_idx").on(t.userId),
  ]
);

/* ── clients ────────────────────────────────────────────────────────────── */
export const clients = pgTable(
  "clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 255 }).notNull(),
    email: varchar("email", { length: 320 }).notNull(),
    company: varchar("company", { length: 255 }),
    addressLine1: varchar("address_line1", { length: 255 }),
    addressLine2: varchar("address_line2", { length: 255 }),
    city: varchar("city", { length: 100 }),
    postcode: varchar("postcode", { length: 20 }),
    country: varchar("country", { length: 100 }).default("United Kingdom"),
    phone: varchar("phone", { length: 50 }),
    paymentTerms: integer("payment_terms").default(30).notNull(), // days
    notes: text("notes"),
    ...timestamps,
  },
  t => [
    index("clients_org_idx").on(t.organizationId),
    index("clients_email_idx").on(t.email),
  ]
);

/* ── invoices ───────────────────────────────────────────────────────────── */
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    number: varchar("number", { length: 32 }).notNull(),
    status: invoiceStatus("status").default("draft").notNull(),
    currency: varchar("currency", { length: 3 }).default("GBP").notNull(),
    issueDate: date("issue_date").notNull(),
    dueDate: date("due_date").notNull(),
    subtotal: numeric("subtotal", { precision: 14, scale: 2 })
      .default("0.00")
      .notNull(),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2 })
      .default("20.00")
      .notNull(),
    taxAmount: numeric("tax_amount", { precision: 14, scale: 2 })
      .default("0.00")
      .notNull(),
    total: numeric("total", { precision: 14, scale: 2 })
      .default("0.00")
      .notNull(),
    // "percent" or "amount"; the discount comes off before VAT.
    discountType: varchar("discount_type", { length: 8 }).$type<
      "percent" | "amount"
    >(),
    discountValue: numeric("discount_value", { precision: 14, scale: 2 })
      .default("0.00")
      .notNull(),
    discountAmount: numeric("discount_amount", { precision: 14, scale: 2 })
      .default("0.00")
      .notNull(),
    // Sum of this invoice's payments, kept in step by recalculateInvoice().
    amountPaid: numeric("amount_paid", { precision: 14, scale: 2 })
      .default("0.00")
      .notNull(),
    // The client's own reference, such as a purchase order number.
    reference: varchar("reference", { length: 120 }),
    // Unguessable part of the client's link, /i/<token>.
    publicToken: varchar("public_token", { length: 64 })
      .default(
        sql`replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')`
      )
      .notNull(),
    viewedAt: timestamp("viewed_at", { withTimezone: true }),
    viewCount: integer("view_count").default(0).notNull(),
    remindersEnabled: boolean("reminders_enabled").default(true).notNull(),
    notes: text("notes"),
    pdfPath: text("pdf_path"),
    stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 255 }),
    paymentLinkUrl: text("payment_link_url"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    ...timestamps,
  },
  t => [
    uniqueIndex("invoices_org_number_idx").on(t.organizationId, t.number),
    uniqueIndex("invoices_public_token_idx").on(t.publicToken),
    index("invoices_org_idx").on(t.organizationId),
    index("invoices_client_idx").on(t.clientId),
    index("invoices_status_idx").on(t.status),
    index("invoices_due_date_idx").on(t.dueDate),
  ]
);

/* ── line items ─────────────────────────────────────────────────────────── */
export const lineItems = pgTable(
  "line_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    description: varchar("description", { length: 500 }).notNull(),
    quantity: numeric("quantity", { precision: 12, scale: 2 })
      .default("1.00")
      .notNull(),
    unitPrice: numeric("unit_price", { precision: 14, scale: 2 }).notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    // VAT % for this line when it differs from the invoice's rate.
    taxRate: numeric("tax_rate", { precision: 5, scale: 2 }),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  t => [index("line_items_invoice_idx").on(t.invoiceId)]
);

/* ── bookings (CRM — enquiries from booking sites like SHOTBYGAFAR) ──────── */
export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    // Who the booking is for. A client row is created/linked on conversion.
    clientId: uuid("client_id").references(() => clients.id, {
      onDelete: "set null",
    }),
    // The invoice raised for this booking, once converted.
    invoiceId: uuid("invoice_id").references(() => invoices.id, {
      onDelete: "set null",
    }),
    name: varchar("name", { length: 255 }).notNull(),
    email: varchar("email", { length: 320 }).notNull(),
    phone: varchar("phone", { length: 50 }),
    // What was booked — e.g. "Wedding", "Portrait Session".
    serviceType: varchar("service_type", { length: 120 }),
    packageName: varchar("package_name", { length: 120 }),
    eventDate: date("event_date"),
    location: varchar("location", { length: 255 }),
    message: text("message"),
    // Quoted amount (ex-VAT). Numeric string, converted for arithmetic only.
    amount: numeric("amount", { precision: 14, scale: 2 }),
    currency: varchar("currency", { length: 3 }).default("GBP").notNull(),
    status: bookingStatus("status").default("new").notNull(),
    // Where the booking came from — the site slug or "manual"/"api".
    source: varchar("source", { length: 80 }).default("api").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    ...timestamps,
  },
  t => [
    index("bookings_org_idx").on(t.organizationId),
    index("bookings_status_idx").on(t.status),
    index("bookings_email_idx").on(t.email),
    index("bookings_created_idx").on(t.createdAt),
  ]
);

/* ── api keys (public REST API auth) ────────────────────────────────────── */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    prefix: varchar("prefix", { length: 20 }).notNull(),
    hashedKey: varchar("hashed_key", { length: 128 }).notNull(),
    scopes: jsonb("scopes").$type<string[]>().default([]).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  t => [
    uniqueIndex("api_keys_hashed_idx").on(t.hashedKey),
    index("api_keys_org_idx").on(t.organizationId),
  ]
);

/* ── subscriptions (Polar.sh) ───────────────────────────────────────────── */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    polarSubscriptionId: varchar("polar_subscription_id", { length: 255 }),
    polarCustomerId: varchar("polar_customer_id", { length: 255 }),
    plan: planTier("plan").default("starter").notNull(),
    status: subscriptionStatus("status").default("active").notNull(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),
    ...timestamps,
  },
  t => [uniqueIndex("subscriptions_org_idx").on(t.organizationId)]
);

/* ── invoice events (the activity log, and one-send-only for reminders) ─── */
export const invoiceEvents = pgTable(
  "invoice_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 32 }).notNull(),
    detail: text("detail"),
    // Set when something may happen once only, e.g. "reminder:3:2026-12-31".
    dedupeKey: varchar("dedupe_key", { length: 80 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  t => [
    index("invoice_events_invoice_idx").on(t.invoiceId, t.createdAt),
    uniqueIndex("invoice_events_dedupe_idx").on(t.invoiceId, t.dedupeKey),
  ]
);

/* ── recurring invoices ─────────────────────────────────────────────────── */
export type InvoiceTemplate = {
  currency: string;
  vatRate: number;
  discountType: "percent" | "amount" | null;
  discountValue: number;
  reference: string | null;
  notes: string | null;
  /** Days between the issue date and the due date. */
  dueDays: number;
  lineItems: {
    description: string;
    quantity: number;
    unitPrice: number;
    taxRate: number | null;
  }[];
};

export const recurringInvoices = pgTable(
  "recurring_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    frequency: varchar("frequency", { length: 12 })
      .$type<"weekly" | "monthly" | "quarterly" | "yearly">()
      .notNull(),
    anchorDay: integer("anchor_day").notNull(),
    nextRunDate: date("next_run_date").notNull(),
    endDate: date("end_date"),
    autoSend: boolean("auto_send").default(false).notNull(),
    active: boolean("active").default(true).notNull(),
    template: jsonb("template").$type<InvoiceTemplate>().notNull(),
    lastInvoiceId: uuid("last_invoice_id").references(() => invoices.id, {
      onDelete: "set null",
    }),
    lastError: text("last_error"),
    ...timestamps,
  },
  t => [
    index("recurring_invoices_org_idx").on(t.organizationId),
    index("recurring_invoices_due_idx").on(t.active, t.nextRunDate),
  ]
);

/* ── payments (money received against an invoice) ───────────────────────── */
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 32 }).default("manual").notNull(),
    providerRef: varchar("provider_ref", { length: 255 }),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    currency: varchar("currency", { length: 3 }).default("GBP").notNull(),
    status: paymentStatus("status").default("pending").notNull(),
    // The day the money arrived, which may not be the day it was entered.
    paidOn: date("paid_on")
      .default(sql`current_date`)
      .notNull(),
    method: varchar("method", { length: 32 }),
    reference: varchar("reference", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  t => [
    index("payments_org_idx").on(t.organizationId),
    index("payments_invoice_idx").on(t.invoiceId),
  ]
);

/* ── webhook events (idempotency for Polar + Stripe) ────────────────────── */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: varchar("provider", { length: 32 }).notNull(),
    eventId: varchar("event_id", { length: 255 }).notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  t => [
    uniqueIndex("webhook_events_provider_event_idx").on(t.provider, t.eventId),
  ]
);

/* ── inferred types ─────────────────────────────────────────────────────── */
export type User = typeof users.$inferSelect;
export type Organization = typeof organizations.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type InsertClient = typeof clients.$inferInsert;
export type Invoice = typeof invoices.$inferSelect;
export type InsertInvoice = typeof invoices.$inferInsert;
export type LineItem = typeof lineItems.$inferSelect;
export type InsertLineItem = typeof lineItems.$inferInsert;
export type Booking = typeof bookings.$inferSelect;
export type InsertBooking = typeof bookings.$inferInsert;
export type ApiKey = typeof apiKeys.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type InvoiceEvent = typeof invoiceEvents.$inferSelect;
export type RecurringInvoice = typeof recurringInvoices.$inferSelect;
