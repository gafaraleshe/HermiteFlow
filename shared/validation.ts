import { z } from "zod";
import { CURRENCIES, FREQUENCIES } from "./invoiceMath";

// ─── Client Schemas ─────────────────────────────────────────────────────────

export const createClientSchema = z.object({
  name: z.string().min(1, "Name is required").max(255),
  email: z.string().email("Invalid email address").max(320),
  company: z.string().max(255).optional().nullable(),
  addressLine1: z.string().max(255).optional().nullable(),
  addressLine2: z.string().max(255).optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  postcode: z.string().max(20).optional().nullable(),
  country: z.string().max(100).optional().nullable(),
  phone: z.string().max(50).optional().nullable(),
  paymentTerms: z.number().int().min(1).max(365).default(30),
  notes: z.string().optional().nullable(),
});

export const updateClientSchema = createClientSchema.partial();

export const clientIdSchema = z.object({
  id: z.string().uuid(),
});

// ─── Line Item Schemas ──────────────────────────────────────────────────────

export const lineItemSchema = z.object({
  description: z.string().min(1, "Description is required").max(500),
  // The ceilings keep every total inside what the maths handles exactly.
  quantity: z.number().positive("Quantity must be positive").max(100_000),
  unitPrice: z
    .number()
    .min(0, "Unit price must be non-negative")
    .max(1_000_000),
  /** VAT % for this line. Leave out to use the invoice's rate. */
  taxRate: z.number().min(0).max(100).optional().nullable(),
  sortOrder: z.number().int().min(0).optional(),
});

// ─── Invoice Schemas ────────────────────────────────────────────────────────

const invoiceExtras = {
  currency: z.enum(CURRENCIES).optional(),
  reference: z.string().trim().max(120).optional().nullable(),
  discountType: z.enum(["percent", "amount"]).optional().nullable(),
  discountValue: z.number().min(0).max(100_000_000).optional(),
  remindersEnabled: z.boolean().optional(),
};
const discountInRange = (v: {
  discountType?: string | null;
  discountValue?: number;
}) => v.discountType !== "percent" || (v.discountValue ?? 0) <= 100;
const discountMessage = {
  message: "A discount can't be more than 100%",
  path: ["discountValue"],
};

const createInvoiceObject = z.object({
  ...invoiceExtras,
  clientId: z.string().uuid("Client is required"),
  issueDate: z.number().int().positive("Issue date is required"), // UTC timestamp ms
  dueDate: z.number().int().positive("Due date is required"), // UTC timestamp ms
  /** Omit to use the workspace's default VAT rate. */
  vatRate: z.number().min(0).max(100).optional(),
  notes: z.string().optional().nullable(),
  lineItems: z
    .array(lineItemSchema)
    .min(1, "At least one line item is required")
    .max(200),
});
export const createInvoiceSchema = createInvoiceObject.refine(
  discountInRange,
  discountMessage
);

export const updateInvoiceSchema = z.object({
  ...invoiceExtras,
  clientId: z.string().uuid().optional(),
  issueDate: z.number().int().positive().optional(),
  dueDate: z.number().int().positive().optional(),
  vatRate: z.number().min(0).max(100).optional(),
  notes: z.string().optional().nullable(),
  status: z.enum(["draft", "sent", "paid", "overdue", "void"]).optional(),
  lineItems: z.array(lineItemSchema).min(1).max(200).optional(),
});

export const invoiceIdSchema = z.object({
  id: z.string().uuid(),
});

export const updateInvoiceByIdSchema = invoiceIdSchema
  .merge(updateInvoiceSchema)
  .refine(discountInRange, discountMessage);

export const invoiceStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["draft", "sent", "paid", "overdue", "void"]),
});

// ─── Payment Schemas ────────────────────────────────────────────────────────

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31")
  .refine(
    v =>
      !Number.isNaN(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
    "That date doesn't exist"
  );

export const paymentMethods = [
  "bank_transfer",
  "card",
  "cash",
  "paypal",
  "other",
] as const;

export const recordPaymentSchema = z.object({
  invoiceId: z.string().uuid(),
  amount: z.number().min(0.01, "Enter the amount you received"),
  paidOn: isoDate.optional(),
  method: z.enum(paymentMethods).optional(),
  reference: z.string().trim().max(255).optional(),
});

export const paymentIdSchema = z.object({ id: z.string().uuid() });

// ─── Repeating Invoice Schemas ──────────────────────────────────────────────

export const createRecurringSchema = z.object({
  /** The invoice to repeat. */
  invoiceId: z.string().uuid(),
  frequency: z.enum(FREQUENCIES),
  nextRunDate: isoDate,
  endDate: isoDate.optional().nullable(),
  autoSend: z.boolean().default(false),
});

export const updateRecurringSchema = z.object({
  id: z.string().uuid(),
  active: z.boolean().optional(),
  autoSend: z.boolean().optional(),
  nextRunDate: isoDate.optional(),
  endDate: isoDate.optional().nullable(),
});

export const publicInvoiceSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{64}$/),
});

// ─── List/Filter Schemas ────────────────────────────────────────────────────

export const listQuerySchema = z.object({
  search: z.string().optional(),
  limit: z.number().int().min(1).max(100).default(50),
  offset: z.number().int().min(0).default(0),
});

export const invoiceListQuerySchema = listQuerySchema.extend({
  status: z
    .enum(["all", "draft", "sent", "paid", "overdue", "void"])
    .default("all"),
  clientId: z.string().uuid().optional(),
});

// ─── Email Schema ───────────────────────────────────────────────────────────

export const sendInvoiceEmailSchema = z.object({
  id: z.string().uuid(),
  to: z.string().email().optional(), // Override client email
  message: z.string().max(5000).optional(),
  /** Send as a payment reminder for an invoice already sent. */
  reminder: z.boolean().optional(),
});

// ─── Booking Schemas (CRM) ──────────────────────────────────────────────────

export const bookingStatusValues = [
  "new",
  "contacted",
  "quoted",
  "confirmed",
  "completed",
  "cancelled",
] as const;

/**
 * A booking as submitted by a booking site (e.g. SHOTBYGAFAR).
 * `autoInvoice` asks HermiteFlow to raise a draft invoice from `amount`
 * immediately; `autoSend` additionally emails it to the customer via Resend.
 */
export const createBookingSchema = z.object({
  name: z.string().min(1, "Name is required").max(255),
  email: z.string().email("Invalid email address").max(320),
  phone: z.string().max(50).optional().nullable(),
  serviceType: z.string().max(120).optional().nullable(),
  packageName: z.string().max(120).optional().nullable(),
  eventDate: z.string().max(40).optional().nullable(), // YYYY-MM-DD
  location: z.string().max(255).optional().nullable(),
  message: z.string().max(8000).optional().nullable(),
  amount: z.number().min(0).optional().nullable(),
  currency: z.string().length(3).optional(),
  source: z.string().max(80).optional(),
  metadata: z.record(z.string(), z.unknown()).optional().nullable(),
  autoInvoice: z.boolean().optional(),
  autoSend: z.boolean().optional(),
});

export const updateBookingStatusSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(bookingStatusValues),
});

export const bookingIdSchema = z.object({
  id: z.string().uuid(),
});

export const bookingListQuerySchema = listQuerySchema.extend({
  status: z.enum(["all", ...bookingStatusValues]).default("all"),
});

/** Convert an existing booking into a draft invoice. */
export const convertBookingSchema = z.object({
  id: z.string().uuid(),
  amount: z.number().min(0).optional(), // override the quoted amount
  send: z.boolean().optional(), // also email the invoice
});

// ─── Organization Schemas ────────────────────────────────────────────────────

export const createOrganizationSchema = z.object({
  name: z.string().min(1, "Name is required").max(255),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform(v => v || null)
    .nullable()
    .optional();

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(255).optional(),
  billingEmail: z
    .union([
      z.literal(""),
      z.string().trim().email("Invalid email address").max(320),
    ])
    .transform(v => v || null)
    .nullable()
    .optional(),
  address: optionalText(500),
  vatNumber: optionalText(32),
  paymentDetails: optionalText(1000),
  defaultVatRate: z.number().min(0).max(100).optional(),
  defaultCurrency: z.enum(CURRENCIES).optional(),
  defaultNotes: optionalText(2000),
  paymentLinkUrl: z
    .union([
      z.literal(""),
      z
        .string()
        .trim()
        .url("Enter the full link, starting with https://")
        .max(500)
        .refine(v => v.startsWith("https://"), "The link must use https://"),
    ])
    .transform(v => v || null)
    .nullable()
    .optional(),
  invoicePrefix: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,12}$/, "Use up to 12 letters, numbers or dashes")
    .optional(),
  /** A small PNG or JPEG as a data: URL, or null to remove it. */
  logoUrl: z
    .string()
    .max(400_000, "Choose an image under 300 KB")
    .regex(
      /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/,
      "Choose a PNG or JPEG image"
    )
    .nullable()
    .optional(),
  autoReminders: z.boolean().optional(),
  reminderDays: z
    .array(z.number().int().min(-30).max(90))
    .max(6)
    .transform(days => Array.from(new Set(days)).sort((a, b) => a - b))
    .optional(),
});

export const checkoutSchema = z.object({
  interval: z.enum(["monthly", "annual"]),
});

export const switchOrganizationSchema = z.object({
  organizationId: z.string().uuid(),
});

// ─── API Key Schemas ────────────────────────────────────────────────────────

/**
 * Known API-key scopes. `owner` is the "special access" scope: it unlocks every
 * capability (used for the account owner's own booking sites, e.g. SHOTBYGAFAR).
 */
export const apiKeyScopeValues = [
  "owner",
  "clients:read",
  "clients:write",
  "invoices:read",
  "invoices:write",
  "bookings:read",
  "bookings:write",
] as const;

export const createApiKeySchema = z.object({
  name: z.string().min(1, "Name is required").max(120),
  test: z.boolean().optional(),
  scopes: z.array(z.enum(apiKeyScopeValues)).optional(),
});

export const apiKeyIdSchema = z.object({
  id: z.string().uuid(),
});
