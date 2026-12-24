/**
 * HermiteFlow data + service layer (Supabase Postgres, multi-tenant).
 *
 * Every function is scoped to an `organizationId`. The tRPC layer resolves the
 * caller's active org from their Supabase identity (see _core/context.ts) and
 * passes it here — business logic never trusts a client-supplied org.
 *
 * Money is stored as Postgres numeric (strings); we convert to Number only for
 * arithmetic to avoid float drift.
 */
import { and, asc, desc, eq, gte, ilike, isNull, or, sql } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import { db } from "./db/client";
import {
  apiKeys,
  bookings,
  clients,
  invoices,
  lineItems,
  memberships,
  organizations,
  subscriptions,
  users,
  type InsertClient,
  type InsertInvoice,
} from "./db/schema";

/* ── pure helpers (unit-tested) ─────────────────────────────────────────── */

export function calculateVat(subtotal: number, vatRate: number = 20) {
  const vatAmount = Number(((subtotal * vatRate) / 100).toFixed(2));
  const total = Number((subtotal + vatAmount).toFixed(2));
  return { subtotal, vatRate, vatAmount, total };
}

/** A short, safe reason for a database failure: never SQL, hosts or secrets. */
export function describeDbError(e: unknown): string {
  const cause = (e as { cause?: unknown })?.cause ?? e;
  const code = (cause as { code?: unknown })?.code;
  return typeof code === "string" && /^[A-Z0-9_]{3,40}$/.test(code)
    ? `database error ${code}`
    : "database error";
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "team"
  );
}

/* ── identity & organizations ───────────────────────────────────────────── */

export type Role = "owner" | "admin" | "member" | "viewer";

export interface ActiveContext {
  userId: string;
  organizationId: string;
  organizationName: string;
  role: Role;
}

/** Mirror a Supabase auth user into our `users` table (idempotent). */
export async function syncUser(u: {
  id: string;
  email: string;
  fullName?: string | null;
  avatarUrl?: string | null;
}) {
  await db
    .insert(users)
    .values({
      id: u.id,
      email: u.email,
      fullName: u.fullName ?? null,
      avatarUrl: u.avatarUrl ?? null,
    })
    .onConflictDoUpdate({
      target: users.id,
      set: { email: u.email, updatedAt: new Date() },
    });
}

export async function getMemberships(userId: string) {
  return db
    .select({
      organizationId: memberships.organizationId,
      role: memberships.role,
      name: organizations.name,
      slug: organizations.slug,
      plan: organizations.plan,
    })
    .from(memberships)
    .innerJoin(organizations, eq(memberships.organizationId, organizations.id))
    .where(eq(memberships.userId, userId))
    .orderBy(asc(organizations.createdAt));
}

/** Create an organization and make `ownerUserId` its owner. */
export async function createOrganization(name: string, ownerUserId: string) {
  return db.transaction(async tx => {
    let slug = slugify(name);
    const exists = await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, slug))
      .limit(1);
    if (exists.length)
      slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;

    const [org] = await tx
      .insert(organizations)
      .values({ name, slug })
      .returning();
    await tx
      .insert(memberships)
      .values({ organizationId: org.id, userId: ownerUserId, role: "owner" });
    return org;
  });
}

/**
 * Resolve the caller's active organization, bootstrapping a personal workspace
 * on first login. Returns the context used to scope every query.
 */
export async function resolveActiveContext(
  user: { id: string; email: string; fullName?: string | null },
  requestedOrgId?: string | null
): Promise<ActiveContext> {
  await syncUser(user);
  let mine = await getMemberships(user.id);

  if (mine.length === 0) {
    const defaultName = user.fullName?.trim()
      ? `${user.fullName.split(" ")[0]}'s workspace`
      : "My workspace";
    await createOrganization(defaultName, user.id);
    mine = await getMemberships(user.id);
  }

  const chosen =
    (requestedOrgId && mine.find(m => m.organizationId === requestedOrgId)) ||
    mine[0];

  return {
    userId: user.id,
    organizationId: chosen.organizationId,
    organizationName: chosen.name,
    role: chosen.role,
  };
}

export async function getOrganization(orgId: string) {
  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  if (!org) throw new Error("Organization not found");
  return org;
}

export async function updateOrganization(
  orgId: string,
  data: {
    name?: string;
    billingEmail?: string | null;
    address?: string | null;
    vatNumber?: string | null;
    paymentDetails?: string | null;
    defaultVatRate?: number;
  }
) {
  const { defaultVatRate, ...rest } = data;
  const [org] = await db
    .update(organizations)
    .set({
      ...rest,
      ...(defaultVatRate !== undefined
        ? { defaultVatRate: String(defaultVatRate) }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(organizations.id, orgId))
    .returning();
  return org;
}

/* ── plan & subscription ────────────────────────────────────────────────── */

/** What the organization has used against its plan's limits. */
export async function getUsage(orgId: string) {
  const now = new Date();
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth())
  );
  const [clientCount, [row]] = await Promise.all([
    getClientCount(orgId),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(invoices)
      .where(
        and(
          eq(invoices.organizationId, orgId),
          gte(invoices.createdAt, monthStart)
        )
      ),
  ]);
  return { clients: clientCount, invoicesThisMonth: row?.count ?? 0 };
}

export async function getSubscription(orgId: string) {
  const [row] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.organizationId, orgId))
    .limit(1);
  return row ?? null;
}

export type SubscriptionUpdate = {
  organizationId: string;
  polarSubscriptionId: string;
  polarCustomerId: string | null;
  status: "active" | "trialing" | "past_due" | "canceled" | "incomplete";
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  changedAt: Date;
};

/** `past_due` keeps access while Polar retries the card. */
export const isEntitled = (status: string) =>
  status === "active" || status === "trialing" || status === "past_due";

/**
 * Should `next` replace the stored subscription? Webhooks can be repeated or
 * arrive out of order, and an organization can cancel and subscribe again.
 */
export function shouldApplySubscription(
  current: {
    polarSubscriptionId: string | null;
    status: string;
    updatedAt: Date;
  } | null,
  next: SubscriptionUpdate
): boolean {
  if (!current) return true;
  if (current.polarSubscriptionId === next.polarSubscriptionId)
    return next.changedAt >= current.updatedAt;
  // A different subscription ending must not switch off the one in use.
  if (!isEntitled(next.status)) return !isEntitled(current.status);
  return !isEntitled(current.status) || next.changedAt >= current.updatedAt;
}

/** Record a subscription's state and set the organization's plan to match. */
export async function applySubscription(next: SubscriptionUpdate) {
  await db.transaction(async tx => {
    // Lock the organization so two deliveries can't interleave.
    const [org] = await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, next.organizationId))
      .for("update");
    if (!org) {
      console.error(
        `[billing] subscription ${next.polarSubscriptionId} names an unknown organization`
      );
      return;
    }
    const [current] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.organizationId, org.id))
      .limit(1);
    if (!shouldApplySubscription(current ?? null, next)) return;

    const values = {
      polarSubscriptionId: next.polarSubscriptionId,
      polarCustomerId: next.polarCustomerId,
      plan: "pro" as const,
      status: next.status,
      currentPeriodEnd: next.currentPeriodEnd,
      cancelAtPeriodEnd: next.cancelAtPeriodEnd,
      updatedAt: next.changedAt,
    };
    await tx
      .insert(subscriptions)
      .values({ organizationId: org.id, ...values })
      .onConflictDoUpdate({
        target: subscriptions.organizationId,
        set: values,
      });
    await tx
      .update(organizations)
      .set({ plan: isEntitled(next.status) ? "pro" : "starter" })
      .where(eq(organizations.id, org.id));
  });
}

/* ── clients ────────────────────────────────────────────────────────────── */

export async function getClients(
  orgId: string,
  opts?: { search?: string; limit?: number; offset?: number }
) {
  const conditions = [eq(clients.organizationId, orgId)];
  if (opts?.search) {
    const q = `%${opts.search}%`;
    conditions.push(
      or(
        ilike(clients.name, q),
        ilike(clients.email, q),
        ilike(clients.company, q)
      )!
    );
  }
  return db
    .select()
    .from(clients)
    .where(and(...conditions))
    .orderBy(desc(clients.updatedAt))
    .limit(opts?.limit ?? 50)
    .offset(opts?.offset ?? 0);
}

export async function getClientCount(orgId: string, search?: string) {
  const conditions = [eq(clients.organizationId, orgId)];
  if (search) {
    const q = `%${search}%`;
    conditions.push(
      or(
        ilike(clients.name, q),
        ilike(clients.email, q),
        ilike(clients.company, q)
      )!
    );
  }
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(clients)
    .where(and(...conditions));
  return row?.count ?? 0;
}

export async function getClientById(id: string, orgId: string) {
  const [row] = await db
    .select()
    .from(clients)
    .where(and(eq(clients.id, id), eq(clients.organizationId, orgId)))
    .limit(1);
  return row;
}

export async function createClient(
  orgId: string,
  data: Omit<InsertClient, "id" | "organizationId" | "createdAt" | "updatedAt">
) {
  const [row] = await db
    .insert(clients)
    .values({ ...data, organizationId: orgId })
    .returning();
  return row;
}

export async function updateClient(
  id: string,
  orgId: string,
  data: Partial<Omit<InsertClient, "id" | "organizationId" | "createdAt">>
) {
  const [row] = await db
    .update(clients)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(clients.id, id), eq(clients.organizationId, orgId)))
    .returning();
  return row;
}

export async function deleteClient(id: string, orgId: string) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(invoices)
    .where(and(eq(invoices.clientId, id), eq(invoices.organizationId, orgId)));
  if ((row?.count ?? 0) > 0) {
    throw new Error("Cannot delete client with existing invoices");
  }
  await db
    .delete(clients)
    .where(and(eq(clients.id, id), eq(clients.organizationId, orgId)));
  return { success: true };
}

/* ── invoices ───────────────────────────────────────────────────────────── */

type InvoiceInput = {
  clientId: string;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  vatRate: number;
  currency?: string;
  notes?: string | null;
};
type LineItemInput = {
  description: string;
  quantity: number;
  unitPrice: number;
  sortOrder?: number;
};

function priceLineItems(items: LineItemInput[]) {
  let subtotal = 0;
  const processed = items.map((item, idx) => {
    const amount = Number((item.quantity * item.unitPrice).toFixed(2));
    subtotal += amount;
    return {
      description: item.description,
      quantity: String(item.quantity),
      unitPrice: String(item.unitPrice),
      amount: String(amount),
      sortOrder: item.sortOrder ?? idx,
    };
  });
  return { subtotal: Number(subtotal.toFixed(2)), processed };
}

const matchesInvoice = (search: string) =>
  or(
    ilike(invoices.number, `%${search}%`),
    ilike(clients.name, `%${search}%`),
    ilike(clients.company, `%${search}%`)
  )!;

export async function getInvoices(
  orgId: string,
  opts?: {
    status?: string;
    clientId?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }
) {
  const conditions = [eq(invoices.organizationId, orgId)];
  if (opts?.status && opts.status !== "all") {
    conditions.push(eq(invoices.status, opts.status as never));
  }
  if (opts?.clientId) conditions.push(eq(invoices.clientId, opts.clientId));
  if (opts?.search) conditions.push(matchesInvoice(opts.search));

  const rows = await db
    .select({
      invoice: invoices,
      clientName: clients.name,
      clientEmail: clients.email,
      clientCompany: clients.company,
    })
    .from(invoices)
    .leftJoin(clients, eq(invoices.clientId, clients.id))
    .where(and(...conditions))
    .orderBy(desc(invoices.createdAt))
    .limit(opts?.limit ?? 50)
    .offset(opts?.offset ?? 0);

  return rows.map(r => ({
    ...r.invoice,
    clientName: r.clientName,
    clientEmail: r.clientEmail,
    clientCompany: r.clientCompany,
  }));
}

export async function getInvoiceCount(
  orgId: string,
  status?: string,
  clientId?: string,
  search?: string
) {
  const conditions = [eq(invoices.organizationId, orgId)];
  if (status && status !== "all") {
    conditions.push(eq(invoices.status, status as never));
  }
  if (clientId) conditions.push(eq(invoices.clientId, clientId));
  if (search) conditions.push(matchesInvoice(search));
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(invoices)
    .leftJoin(clients, eq(invoices.clientId, clients.id))
    .where(and(...conditions));
  return row?.count ?? 0;
}

export async function getInvoiceById(id: string, orgId: string) {
  const [row] = await db
    .select({
      invoice: invoices,
      clientName: clients.name,
      clientEmail: clients.email,
      clientCompany: clients.company,
      clientAddressLine1: clients.addressLine1,
      clientAddressLine2: clients.addressLine2,
      clientCity: clients.city,
      clientPostcode: clients.postcode,
      clientCountry: clients.country,
    })
    .from(invoices)
    .leftJoin(clients, eq(invoices.clientId, clients.id))
    .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)))
    .limit(1);
  if (!row) return undefined;

  const items = await db
    .select()
    .from(lineItems)
    .where(eq(lineItems.invoiceId, id))
    .orderBy(asc(lineItems.sortOrder));

  return {
    ...row.invoice,
    clientName: row.clientName,
    clientEmail: row.clientEmail,
    clientCompany: row.clientCompany,
    clientAddressLine1: row.clientAddressLine1,
    clientAddressLine2: row.clientAddressLine2,
    clientCity: row.clientCity,
    clientPostcode: row.clientPostcode,
    clientCountry: row.clientCountry,
    lineItems: items,
  };
}

async function nextInvoiceNumber(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  orgId: string
): Promise<string> {
  const [org] = await tx
    .update(organizations)
    .set({ invoiceSeq: sql`${organizations.invoiceSeq} + 1` })
    .where(eq(organizations.id, orgId))
    .returning({ seq: organizations.invoiceSeq });
  const year = new Date().getFullYear();
  return `INV-${year}-${String(org.seq).padStart(3, "0")}`;
}

export async function createInvoice(
  orgId: string,
  data: InvoiceInput,
  items: LineItemInput[]
) {
  const { subtotal, processed } = priceLineItems(items);
  const { vatRate, vatAmount, total } = calculateVat(subtotal, data.vatRate);

  const id = await db.transaction(async tx => {
    const number = await nextInvoiceNumber(tx, orgId);
    const [inv] = await tx
      .insert(invoices)
      .values({
        organizationId: orgId,
        clientId: data.clientId,
        number,
        currency: data.currency ?? "GBP",
        issueDate: data.issueDate,
        dueDate: data.dueDate,
        notes: data.notes ?? null,
        subtotal: String(subtotal),
        taxRate: String(vatRate),
        taxAmount: String(vatAmount),
        total: String(total),
      } satisfies InsertInvoice)
      .returning({ id: invoices.id });
    if (processed.length) {
      await tx
        .insert(lineItems)
        .values(processed.map(p => ({ ...p, invoiceId: inv.id })));
    }
    return inv.id;
  });

  return getInvoiceById(id, orgId);
}

export async function updateInvoice(
  id: string,
  orgId: string,
  data: Partial<InvoiceInput>,
  items?: LineItemInput[]
) {
  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (data.clientId) patch.clientId = data.clientId;
  if (data.issueDate) patch.issueDate = data.issueDate;
  if (data.dueDate) patch.dueDate = data.dueDate;
  if (data.notes !== undefined) patch.notes = data.notes;

  // Totals depend on both the items and the rate, so changing either one has to
  // reprice with the other's stored value.
  if (items !== undefined || data.vatRate !== undefined) {
    const existing = await getInvoiceById(id, orgId);
    if (!existing) return undefined;
    const { subtotal, processed } = priceLineItems(
      items ??
        existing.lineItems.map(li => ({
          description: li.description,
          quantity: Number(li.quantity),
          unitPrice: Number(li.unitPrice),
          sortOrder: li.sortOrder,
        }))
    );
    const { vatRate, vatAmount, total } = calculateVat(
      subtotal,
      data.vatRate ?? Number(existing.taxRate)
    );
    await db.transaction(async tx => {
      await tx.delete(lineItems).where(eq(lineItems.invoiceId, id));
      if (processed.length) {
        await tx
          .insert(lineItems)
          .values(processed.map(p => ({ ...p, invoiceId: id })));
      }
      await tx
        .update(invoices)
        .set({
          ...patch,
          subtotal: String(subtotal),
          taxRate: String(vatRate),
          taxAmount: String(vatAmount),
          total: String(total),
        })
        .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)));
    });
  } else {
    await db
      .update(invoices)
      .set(patch)
      .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)));
  }
  return getInvoiceById(id, orgId);
}

export async function updateInvoiceStatus(
  id: string,
  orgId: string,
  status: "draft" | "sent" | "paid" | "overdue"
) {
  const patch: Record<string, unknown> = { status, updatedAt: new Date() };
  if (status === "sent") patch.sentAt = new Date();
  if (status === "paid") patch.paidAt = new Date();
  await db
    .update(invoices)
    .set(patch)
    .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)));
  return getInvoiceById(id, orgId);
}

export async function deleteInvoice(id: string, orgId: string) {
  await db
    .delete(invoices)
    .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)));
  return { success: true };
}

/* ── dashboard & jobs ───────────────────────────────────────────────────── */

export async function getDashboardStats(orgId: string) {
  const [rev] = await db
    .select({
      totalPaid: sql<string>`coalesce(sum(case when ${invoices.status} = 'paid' then ${invoices.total} else 0 end), 0)`,
      totalOutstanding: sql<string>`coalesce(sum(case when ${invoices.status} in ('sent','overdue') then ${invoices.total} else 0 end), 0)`,
      overdueCount: sql<number>`coalesce(sum(case when ${invoices.status} = 'overdue' then 1 else 0 end), 0)::int`,
      paidCount: sql<number>`coalesce(sum(case when ${invoices.status} = 'paid' then 1 else 0 end), 0)::int`,
      invoiceCount: sql<number>`count(*)::int`,
    })
    .from(invoices)
    .where(eq(invoices.organizationId, orgId));

  const [cl] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(clients)
    .where(eq(clients.organizationId, orgId));

  return {
    totalRevenue: Number(rev?.totalPaid ?? 0),
    outstanding: Number(rev?.totalOutstanding ?? 0),
    overdueCount: Number(rev?.overdueCount ?? 0),
    paidCount: Number(rev?.paidCount ?? 0),
    clientCount: Number(cl?.count ?? 0),
    invoiceCount: Number(rev?.invoiceCount ?? 0),
  };
}

/* ── bookings (CRM) ─────────────────────────────────────────────────────── */

type BookingInput = {
  name: string;
  email: string;
  phone?: string | null;
  serviceType?: string | null;
  packageName?: string | null;
  eventDate?: string | null; // YYYY-MM-DD
  location?: string | null;
  message?: string | null;
  amount?: number | null;
  currency?: string;
  source?: string;
  metadata?: Record<string, unknown> | null;
};

const isoDay = (d: Date = new Date()) => d.toISOString().slice(0, 10);

const matchesBooking = (search: string) => {
  const q = `%${search}%`;
  return or(
    ilike(bookings.name, q),
    ilike(bookings.email, q),
    ilike(bookings.serviceType, q),
    ilike(bookings.packageName, q)
  )!;
};

export async function getBookings(
  orgId: string,
  opts?: { status?: string; search?: string; limit?: number; offset?: number }
) {
  const conditions = [eq(bookings.organizationId, orgId)];
  if (opts?.status && opts.status !== "all") {
    conditions.push(eq(bookings.status, opts.status as never));
  }
  if (opts?.search) conditions.push(matchesBooking(opts.search));
  return db
    .select()
    .from(bookings)
    .where(and(...conditions))
    .orderBy(desc(bookings.createdAt))
    .limit(opts?.limit ?? 50)
    .offset(opts?.offset ?? 0);
}

export async function getBookingCount(
  orgId: string,
  status?: string,
  search?: string
) {
  const conditions = [eq(bookings.organizationId, orgId)];
  if (status && status !== "all") {
    conditions.push(eq(bookings.status, status as never));
  }
  if (search) conditions.push(matchesBooking(search));
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(bookings)
    .where(and(...conditions));
  return row?.count ?? 0;
}

export async function getBookingById(id: string, orgId: string) {
  const [row] = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, id), eq(bookings.organizationId, orgId)))
    .limit(1);
  return row;
}

export async function createBooking(orgId: string, data: BookingInput) {
  const [row] = await db
    .insert(bookings)
    .values({
      organizationId: orgId,
      name: data.name,
      email: data.email,
      phone: data.phone ?? null,
      serviceType: data.serviceType ?? null,
      packageName: data.packageName ?? null,
      eventDate: data.eventDate ?? null,
      location: data.location ?? null,
      message: data.message ?? null,
      amount: data.amount != null ? String(data.amount) : null,
      currency: data.currency ?? "GBP",
      source: data.source ?? "api",
      metadata: data.metadata ?? null,
    })
    .returning();
  return row;
}

export async function updateBookingStatus(
  id: string,
  orgId: string,
  status: (typeof bookings.status.enumValues)[number]
) {
  const [row] = await db
    .update(bookings)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(bookings.id, id), eq(bookings.organizationId, orgId)))
    .returning();
  return row;
}

export async function deleteBooking(id: string, orgId: string) {
  await db
    .delete(bookings)
    .where(and(eq(bookings.id, id), eq(bookings.organizationId, orgId)));
  return { success: true };
}

/** Find an existing client by email within an org, or create one. */
export async function upsertClientByEmail(
  orgId: string,
  data: { name: string; email: string; phone?: string | null }
) {
  const [existing] = await db
    .select()
    .from(clients)
    .where(
      and(eq(clients.organizationId, orgId), eq(clients.email, data.email))
    )
    .limit(1);
  if (existing) return existing;
  return createClient(orgId, {
    name: data.name,
    email: data.email,
    phone: data.phone ?? null,
  });
}

/**
 * Convert a booking into a draft invoice: ensure a client exists, raise a
 * single-line invoice for the quoted amount, and link both back to the booking.
 * Returns the created invoice (with line items) or throws if it can't price it.
 */
export async function convertBookingToInvoice(
  id: string,
  orgId: string,
  opts?: { amount?: number; vatRate?: number }
) {
  const booking = await getBookingById(id, orgId);
  if (!booking) throw new Error("Booking not found");

  const amount = opts?.amount ?? (booking.amount ? Number(booking.amount) : 0);
  if (!amount || amount <= 0) {
    throw new Error(
      "Booking has no quoted amount — pass an amount to convert it to an invoice."
    );
  }

  const client = await upsertClientByEmail(orgId, {
    name: booking.name,
    email: booking.email,
    phone: booking.phone,
  });

  const description =
    booking.packageName || booking.serviceType || "Photography services";

  const invoice = await createInvoice(
    orgId,
    {
      clientId: client.id,
      issueDate: isoDay(),
      dueDate: isoDay(
        new Date(Date.now() + (client.paymentTerms ?? 30) * 86_400_000)
      ),
      vatRate:
        opts?.vatRate ?? Number((await getOrganization(orgId)).defaultVatRate),
      currency: booking.currency,
      notes: bookingNotes(booking),
    },
    [{ description, quantity: 1, unitPrice: amount }]
  );

  await db
    .update(bookings)
    .set({
      clientId: client.id,
      invoiceId: invoice?.id ?? null,
      status: booking.status === "new" ? "quoted" : booking.status,
      updatedAt: new Date(),
    })
    .where(and(eq(bookings.id, id), eq(bookings.organizationId, orgId)));

  return invoice;
}

function bookingNotes(b: {
  serviceType: string | null;
  eventDate: string | null;
  location: string | null;
}): string {
  const parts: string[] = [];
  if (b.serviceType) parts.push(`Service: ${b.serviceType}`);
  if (b.eventDate) parts.push(`Date: ${b.eventDate}`);
  if (b.location) parts.push(`Location: ${b.location}`);
  return parts.join(" · ");
}

export async function getBookingStats(orgId: string) {
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      newCount: sql<number>`coalesce(sum(case when ${bookings.status} = 'new' then 1 else 0 end), 0)::int`,
      confirmedCount: sql<number>`coalesce(sum(case when ${bookings.status} = 'confirmed' then 1 else 0 end), 0)::int`,
      completedCount: sql<number>`coalesce(sum(case when ${bookings.status} = 'completed' then 1 else 0 end), 0)::int`,
      pipelineValue: sql<string>`coalesce(sum(case when ${bookings.status} in ('new','contacted','quoted','confirmed') then ${bookings.amount} else 0 end), 0)`,
    })
    .from(bookings)
    .where(eq(bookings.organizationId, orgId));
  return {
    total: Number(row?.total ?? 0),
    newCount: Number(row?.newCount ?? 0),
    confirmedCount: Number(row?.confirmedCount ?? 0),
    completedCount: Number(row?.completedCount ?? 0),
    pipelineValue: Number(row?.pipelineValue ?? 0),
  };
}

/* ── API keys (public REST auth) ────────────────────────────────────────── */

const API_KEY_BYTES = 24;

/** SHA-256 of the raw key — only the hash is ever stored. */
function hashApiKey(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export type ApiKeyContext = {
  user: { id: string; email: string | null; fullName: string | null };
  active: ActiveContext;
  scopes: string[];
};

/**
 * Mint a new API key for an organization. Returns the one-time plaintext key
 * (shown to the caller once) plus the stored row (hash + prefix only).
 */
export async function createApiKey(
  organizationId: string,
  name: string,
  opts?: { test?: boolean; scopes?: string[] }
) {
  const secret = randomBytes(API_KEY_BYTES).toString("base64url");
  const key = `ifk_${opts?.test ? "test" : "live"}_${secret}`;
  const [row] = await db
    .insert(apiKeys)
    .values({
      organizationId,
      name,
      prefix: key.slice(0, 12), // ifk_live_XXX — safe to display
      hashedKey: hashApiKey(key),
      scopes: opts?.scopes ?? [],
    })
    .returning({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      scopes: apiKeys.scopes,
      createdAt: apiKeys.createdAt,
    });
  return { key, apiKey: row };
}

/** List an org's keys (metadata only — never the secret). */
export async function listApiKeys(organizationId: string) {
  return db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      scopes: apiKeys.scopes,
      lastUsedAt: apiKeys.lastUsedAt,
      revokedAt: apiKeys.revokedAt,
      createdAt: apiKeys.createdAt,
    })
    .from(apiKeys)
    .where(eq(apiKeys.organizationId, organizationId))
    .orderBy(desc(apiKeys.createdAt));
}

/** Revoke a key. Returns the id, or null if not found / already revoked. */
export async function revokeApiKey(organizationId: string, id: string) {
  const [row] = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(apiKeys.id, id),
        eq(apiKeys.organizationId, organizationId),
        isNull(apiKeys.revokedAt)
      )
    )
    .returning({ id: apiKeys.id });
  return row ?? null;
}

/**
 * Resolve a raw API key into the same context shape a protected tRPC procedure
 * expects (user + active org), or null if the key is missing/invalid/revoked.
 * The acting user is the org owner, so createCaller-backed logic behaves as if
 * an owner made the call.
 */
export async function resolveApiKeyContext(
  raw: string
): Promise<ApiKeyContext | null> {
  if (!raw.startsWith("ifk_")) return null;

  const [key] = await db
    .select()
    .from(apiKeys)
    .where(
      and(eq(apiKeys.hashedKey, hashApiKey(raw)), isNull(apiKeys.revokedAt))
    )
    .limit(1);
  if (!key) return null;

  const [org] = await db
    .select({ id: organizations.id, name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, key.organizationId))
    .limit(1);
  if (!org) return null;

  const [owner] = await db
    .select({ userId: memberships.userId, role: memberships.role })
    .from(memberships)
    .where(eq(memberships.organizationId, org.id))
    .orderBy(sql`case when ${memberships.role} = 'owner' then 0 else 1 end`)
    .limit(1);

  // Best-effort usage stamp — don't await/block the request on it.
  void db
    .update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiKeys.id, key.id));

  const userId = owner?.userId ?? `apikey:${key.id}`;
  return {
    user: { id: userId, email: null, fullName: `API key: ${key.name}` },
    active: {
      userId,
      organizationId: org.id,
      organizationName: org.name,
      role: owner?.role ?? "admin",
    },
    scopes: key.scopes ?? [],
  };
}

/**
 * Flip sent invoices past their due date to overdue, for ONE organization.
 *
 * This is the variant any request-scoped caller must use. The unscoped sweep
 * below writes rows belonging to every tenant, which is never correct to run on
 * behalf of a signed-in user.
 */
export async function flagOverdueInvoicesForOrg(orgId: string) {
  const rows = await db
    .update(invoices)
    .set({ status: "overdue" })
    .where(
      and(
        eq(invoices.organizationId, orgId),
        eq(invoices.status, "sent"),
        sql`${invoices.dueDate} < current_date`
      )
    )
    .returning({ id: invoices.id });
  return rows.length;
}

/**
 * Flip sent invoices past their due date to overdue across EVERY organization.
 *
 * Deliberately not reachable from a user request: it is an unbounded write over
 * the whole table and crosses tenant boundaries. Only the CRON_SECRET-gated job
 * endpoint (`GET /api/jobs/flag-overdue`) may call it.
 */
export async function flagOverdueInvoicesAllOrgs() {
  const rows = await db
    .update(invoices)
    .set({ status: "overdue" })
    .where(
      and(eq(invoices.status, "sent"), sql`${invoices.dueDate} < current_date`)
    )
    .returning({ id: invoices.id });
  return rows.length;
}
