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
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import {
  balanceDue,
  invoiceTotals,
  issuedStatus,
  nextRunDate,
  type DiscountType,
} from "../shared/invoiceMath";
import { db } from "./db/client";
import {
  apiKeys,
  bookings,
  clients,
  invoiceEvents,
  invoices,
  lineItems,
  memberships,
  organizations,
  payments,
  recurringInvoices,
  subscriptions,
  users,
  type InsertClient,
  type InvoiceTemplate,
  type Organization,
} from "./db/schema";

/* ── pure helpers (unit-tested) ─────────────────────────────────────────── */

export function calculateVat(subtotal: number, vatRate: number = 20) {
  const t = invoiceTotals([{ quantity: 1, unitPrice: subtotal }], {
    taxRate: vatRate,
  });
  return { subtotal, vatRate, vatAmount: t.taxAmount, total: t.total };
}

const isoDay = (d: Date = new Date()) => d.toISOString().slice(0, 10);

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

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
  data: Partial<
    Pick<
      Organization,
      | "name"
      | "billingEmail"
      | "address"
      | "vatNumber"
      | "paymentDetails"
      | "paymentLinkUrl"
      | "defaultNotes"
      | "defaultCurrency"
      | "invoicePrefix"
      | "logoUrl"
      | "autoReminders"
      | "reminderDays"
    >
  > & { defaultVatRate?: number }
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

export type InvoiceInput = {
  clientId: string;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  vatRate: number;
  currency?: string;
  reference?: string | null;
  discountType?: DiscountType | null;
  discountValue?: number;
  remindersEnabled?: boolean;
  notes?: string | null;
};
export type LineItemInput = {
  description: string;
  quantity: number;
  unitPrice: number;
  taxRate?: number | null;
  sortOrder?: number;
};

/** The figures and rows to store for these lines. */
function priceInvoice(
  items: LineItemInput[],
  p: {
    vatRate: number;
    discountType?: DiscountType | null;
    discountValue?: number;
  }
) {
  const t = invoiceTotals(items, {
    taxRate: p.vatRate,
    discountType: p.discountType,
    discountValue: p.discountValue,
  });
  return {
    money: {
      subtotal: String(t.subtotal),
      discountType: p.discountType ?? null,
      discountValue: String(p.discountType ? (p.discountValue ?? 0) : 0),
      discountAmount: String(t.discountAmount),
      taxRate: String(p.vatRate),
      taxAmount: String(t.taxAmount),
      total: String(t.total),
    },
    rows: items.map((item, i) => ({
      description: item.description,
      quantity: String(item.quantity),
      unitPrice: String(item.unitPrice),
      taxRate: item.taxRate == null ? null : String(item.taxRate),
      amount: String(t.lineAmounts[i]),
      sortOrder: item.sortOrder ?? i,
    })),
  };
}

/* ── activity log ───────────────────────────────────────────────────────── */

export type InvoiceEventType =
  | "created"
  | "sent"
  | "marked_sent"
  | "viewed"
  | "reminder"
  | "payment"
  | "payment_removed"
  | "voided";

async function logEvent(
  tx: Tx | typeof db,
  orgId: string,
  invoiceId: string,
  type: InvoiceEventType,
  detail?: string | null
) {
  await tx
    .insert(invoiceEvents)
    .values({ organizationId: orgId, invoiceId, type, detail: detail ?? null });
}

export const logInvoiceEvent = (
  orgId: string,
  invoiceId: string,
  type: InvoiceEventType,
  detail?: string | null
) => logEvent(db, orgId, invoiceId, type, detail);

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
    .orderBy(desc(invoices.createdAt), desc(invoices.id))
    .limit(opts?.limit ?? 50)
    .offset(opts?.offset ?? 0);

  return rows.map(r => ({
    ...r.invoice,
    balance: balanceDue(r.invoice.total, r.invoice.amountPaid),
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

async function loadInvoice(where: ReturnType<typeof and>) {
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
    .where(where)
    .limit(1);
  if (!row) return undefined;

  const { invoice, ...client } = row;
  const [items, received] = await Promise.all([
    db
      .select()
      .from(lineItems)
      .where(eq(lineItems.invoiceId, invoice.id))
      .orderBy(asc(lineItems.sortOrder)),
    db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.invoiceId, invoice.id),
          eq(payments.status, "succeeded")
        )
      )
      .orderBy(asc(payments.paidOn), asc(payments.createdAt)),
  ]);
  return {
    ...invoice,
    ...client,
    balance: balanceDue(invoice.total, invoice.amountPaid),
    lineItems: items,
    payments: received,
  };
}

export type FullInvoice = NonNullable<Awaited<ReturnType<typeof loadInvoice>>>;

export const getInvoiceById = (id: string, orgId: string) =>
  loadInvoice(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)));

/** The invoice behind a client's link. Drafts have not been shared yet. */
export const getInvoiceByToken = (token: string) =>
  loadInvoice(
    and(eq(invoices.publicToken, token), ne(invoices.status, "draft"))
  );

/** Count a client opening their link; logs only the first view. */
export async function recordInvoiceView(token: string) {
  const [row] = await db
    .update(invoices)
    .set({
      viewCount: sql`${invoices.viewCount} + 1`,
      viewedAt: sql`coalesce(${invoices.viewedAt}, now())`,
    })
    .where(and(eq(invoices.publicToken, token), ne(invoices.status, "draft")))
    .returning({
      id: invoices.id,
      orgId: invoices.organizationId,
      count: invoices.viewCount,
    });
  if (row?.count === 1) await logEvent(db, row.orgId, row.id, "viewed");
}

export async function getInvoiceEvents(id: string, orgId: string) {
  return db
    .select({
      id: invoiceEvents.id,
      type: invoiceEvents.type,
      detail: invoiceEvents.detail,
      createdAt: invoiceEvents.createdAt,
    })
    .from(invoiceEvents)
    .where(
      and(
        eq(invoiceEvents.invoiceId, id),
        eq(invoiceEvents.organizationId, orgId)
      )
    )
    .orderBy(desc(invoiceEvents.createdAt))
    .limit(50);
}

/** Things billed before, newest price first, for filling in new lines. */
export async function getLineSuggestions(orgId: string) {
  const rows = await db
    .select({
      description: lineItems.description,
      unitPrice: lineItems.unitPrice,
    })
    .from(lineItems)
    .innerJoin(invoices, eq(lineItems.invoiceId, invoices.id))
    .where(eq(invoices.organizationId, orgId))
    .orderBy(desc(invoices.createdAt))
    .limit(300);
  const seen = new Map<string, number>();
  for (const row of rows)
    if (!seen.has(row.description))
      seen.set(row.description, Number(row.unitPrice));
  return Array.from(seen, ([description, unitPrice]) => ({
    description,
    unitPrice,
  })).slice(0, 50);
}

async function nextInvoiceNumber(tx: Tx, orgId: string): Promise<string> {
  const [org] = await tx
    .update(organizations)
    .set({ invoiceSeq: sql`${organizations.invoiceSeq} + 1` })
    .where(eq(organizations.id, orgId))
    .returning({
      seq: organizations.invoiceSeq,
      prefix: organizations.invoicePrefix,
    });
  const year = new Date().getFullYear();
  return `${org.prefix}-${year}-${String(org.seq).padStart(3, "0")}`;
}

async function insertInvoice(
  tx: Tx,
  orgId: string,
  data: InvoiceInput,
  items: LineItemInput[]
): Promise<string> {
  const { money, rows } = priceInvoice(items, data);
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
      reference: data.reference ?? null,
      remindersEnabled: data.remindersEnabled ?? true,
      notes: data.notes ?? null,
      ...money,
    })
    .returning({ id: invoices.id });
  if (rows.length)
    await tx
      .insert(lineItems)
      .values(rows.map(row => ({ ...row, invoiceId: inv.id })));
  await logEvent(tx, orgId, inv.id, "created");
  return inv.id;
}

export async function createInvoice(
  orgId: string,
  data: InvoiceInput,
  items: LineItemInput[]
) {
  const id = await db.transaction(tx => insertInvoice(tx, orgId, data, items));
  return getInvoiceById(id, orgId);
}

/**
 * Bring an invoice's paid amount and status in line with its payments, total
 * and due date. Call inside the transaction that changed any of them. Drafts
 * and void invoices keep their status.
 */
async function recalculateInvoice(tx: Tx, id: string) {
  const [[inv], [sum]] = [
    await tx.select().from(invoices).where(eq(invoices.id, id)).for("update"),
    await tx
      .select({
        paid: sql<string>`coalesce(sum(${payments.amount}), 0)`,
        last: sql<string | null>`max(${payments.paidOn})`,
      })
      .from(payments)
      .where(and(eq(payments.invoiceId, id), eq(payments.status, "succeeded"))),
  ];
  const paid = sum?.paid ?? "0";
  const keep = inv.status === "draft" || inv.status === "void";
  const status = keep
    ? inv.status
    : issuedStatus(inv.total, paid, inv.dueDate, isoDay());
  await tx
    .update(invoices)
    .set({
      amountPaid: paid,
      status,
      paidAt:
        status === "paid"
          ? sum?.last
            ? new Date(sum.last)
            : (inv.paidAt ?? new Date())
          : null,
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, id));
}

export async function updateInvoice(
  id: string,
  orgId: string,
  data: Partial<InvoiceInput>,
  items?: LineItemInput[]
) {
  const existing = await getInvoiceById(id, orgId);
  if (!existing) return undefined;

  // Totals depend on the lines, the VAT rate and the discount together, so
  // changing one reprices with the stored value of the others.
  const { money, rows } = priceInvoice(
    items ??
      existing.lineItems.map(li => ({
        description: li.description,
        quantity: Number(li.quantity),
        unitPrice: Number(li.unitPrice),
        taxRate: li.taxRate == null ? null : Number(li.taxRate),
        sortOrder: li.sortOrder,
      })),
    {
      vatRate: data.vatRate ?? Number(existing.taxRate),
      discountType:
        data.discountType === undefined
          ? existing.discountType
          : data.discountType,
      discountValue: data.discountValue ?? Number(existing.discountValue),
    }
  );
  await db.transaction(async tx => {
    await tx
      .update(invoices)
      .set({
        ...money,
        ...(data.clientId ? { clientId: data.clientId } : {}),
        ...(data.issueDate ? { issueDate: data.issueDate } : {}),
        ...(data.dueDate ? { dueDate: data.dueDate } : {}),
        ...(data.currency ? { currency: data.currency } : {}),
        ...(data.reference !== undefined ? { reference: data.reference } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.remindersEnabled !== undefined
          ? { remindersEnabled: data.remindersEnabled }
          : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)));
    if (items) {
      await tx.delete(lineItems).where(eq(lineItems.invoiceId, id));
      await tx
        .insert(lineItems)
        .values(rows.map(row => ({ ...row, invoiceId: id })));
    }
    await recalculateInvoice(tx, id);
  });
  return getInvoiceById(id, orgId);
}

/** Issue a draft: from here on it is owed, and its number is used. */
export async function markInvoiceSent(
  id: string,
  orgId: string,
  event?: { type: "sent" | "marked_sent"; detail?: string }
) {
  await db.transaction(async tx => {
    const [row] = await tx
      .update(invoices)
      .set({ status: "sent", sentAt: new Date() })
      .where(
        and(
          eq(invoices.id, id),
          eq(invoices.organizationId, orgId),
          eq(invoices.status, "draft")
        )
      )
      .returning({ id: invoices.id });
    if (row) await recalculateInvoice(tx, id);
    if (event) await logEvent(tx, orgId, id, event.type, event.detail);
  });
}

export async function voidInvoice(id: string, orgId: string) {
  await db.transaction(async tx => {
    await tx
      .update(invoices)
      .set({ status: "void", updatedAt: new Date() })
      .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)));
    await logEvent(tx, orgId, id, "voided");
  });
  return getInvoiceById(id, orgId);
}

/** Take an unpaid invoice back to draft, so it can be corrected and resent. */
export async function reopenInvoice(id: string, orgId: string) {
  await db
    .update(invoices)
    .set({ status: "draft", sentAt: null, updatedAt: new Date() })
    .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)));
  return getInvoiceById(id, orgId);
}

export async function deleteInvoice(id: string, orgId: string) {
  await db
    .delete(invoices)
    .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)));
  return { success: true };
}

/* ── payments ───────────────────────────────────────────────────────────── */

export class PaymentError extends Error {}

/**
 * Record money received. `amount` defaults to everything still owed. The
 * invoice is locked first, so two people can't both record the last payment.
 */
export async function recordPayment(
  invoiceId: string,
  orgId: string,
  p: {
    amount?: number;
    paidOn?: string;
    method?: string;
    reference?: string;
  } = {}
) {
  await db.transaction(async tx => {
    const [inv] = await tx
      .select()
      .from(invoices)
      .where(
        and(eq(invoices.id, invoiceId), eq(invoices.organizationId, orgId))
      )
      .for("update");
    if (!inv) throw new PaymentError("Invoice not found");
    if (inv.status === "void")
      throw new PaymentError("A void invoice can't take payments.");
    const owed = balanceDue(inv.total, inv.amountPaid);
    const amount = p.amount ?? owed;
    if (inv.status !== "draft" && owed === 0)
      throw new PaymentError("This invoice is already paid in full.");
    if (amount > owed)
      throw new PaymentError(
        `That's more than the ${owed.toFixed(2)} ${inv.currency} still owed.`
      );
    if (inv.status === "draft")
      await tx
        .update(invoices)
        .set({ status: "sent", sentAt: new Date() })
        .where(eq(invoices.id, inv.id));
    if (amount > 0) {
      await tx.insert(payments).values({
        organizationId: orgId,
        invoiceId,
        provider: "manual",
        amount: String(amount),
        currency: inv.currency,
        status: "succeeded",
        paidOn: p.paidOn ?? isoDay(),
        method: p.method ?? null,
        reference: p.reference || null,
      });
      await logEvent(
        tx,
        orgId,
        invoiceId,
        "payment",
        `${amount.toFixed(2)} ${inv.currency}`
      );
    }
    await recalculateInvoice(tx, invoiceId);
  });
  return getInvoiceById(invoiceId, orgId);
}

/** Undo a payment entered by mistake. */
export async function deletePayment(id: string, orgId: string) {
  return db.transaction(async tx => {
    const [row] = await tx
      .delete(payments)
      .where(
        and(
          eq(payments.id, id),
          eq(payments.organizationId, orgId),
          eq(payments.provider, "manual")
        )
      )
      .returning();
    if (!row) return null;
    await logEvent(
      tx,
      orgId,
      row.invoiceId,
      "payment_removed",
      `${row.amount} ${row.currency}`
    );
    await recalculateInvoice(tx, row.invoiceId);
    return row;
  });
}

/* ── recurring invoices ─────────────────────────────────────────────────── */

export async function getRecurring(orgId: string) {
  const rows = await db
    .select({ recurring: recurringInvoices, clientName: clients.name })
    .from(recurringInvoices)
    .innerJoin(clients, eq(recurringInvoices.clientId, clients.id))
    .where(eq(recurringInvoices.organizationId, orgId))
    .orderBy(
      desc(recurringInvoices.active),
      asc(recurringInvoices.nextRunDate)
    );
  return rows.map(({ recurring: r, clientName }) => ({
    id: r.id,
    clientName,
    frequency: r.frequency,
    nextRunDate: r.nextRunDate,
    endDate: r.endDate,
    autoSend: r.autoSend,
    active: r.active,
    lastInvoiceId: r.lastInvoiceId,
    lastError: r.lastError,
    currency: r.template.currency,
    summary: r.template.lineItems[0]?.description ?? "",
    total: invoiceTotals(r.template.lineItems, {
      taxRate: r.template.vatRate,
      discountType: r.template.discountType,
      discountValue: r.template.discountValue,
    }).total,
  }));
}

/** Everything about an invoice that should repeat. */
export function toTemplate(inv: FullInvoice): InvoiceTemplate {
  return {
    currency: inv.currency,
    vatRate: Number(inv.taxRate),
    discountType: inv.discountType,
    discountValue: Number(inv.discountValue),
    reference: inv.reference,
    notes: inv.notes,
    dueDays: Math.max(
      0,
      Math.round((Date.parse(inv.dueDate) - Date.parse(inv.issueDate)) / 864e5)
    ),
    lineItems: inv.lineItems.map(li => ({
      description: li.description,
      quantity: Number(li.quantity),
      unitPrice: Number(li.unitPrice),
      taxRate: li.taxRate == null ? null : Number(li.taxRate),
    })),
  };
}

function fromTemplate(
  clientId: string,
  t: InvoiceTemplate,
  issueDate: string
): [InvoiceInput, LineItemInput[]] {
  return [
    {
      clientId,
      issueDate,
      dueDate: isoDay(new Date(Date.parse(issueDate) + t.dueDays * 864e5)),
      vatRate: t.vatRate,
      currency: t.currency,
      discountType: t.discountType,
      discountValue: t.discountValue,
      reference: t.reference,
      notes: t.notes,
    },
    t.lineItems,
  ];
}

/** A new draft with the same client, lines and terms, dated today. */
export async function duplicateInvoice(inv: FullInvoice, orgId: string) {
  return createInvoice(
    orgId,
    ...fromTemplate(inv.clientId, toTemplate(inv), isoDay())
  );
}

export async function createRecurring(
  inv: FullInvoice,
  orgId: string,
  p: {
    frequency: "weekly" | "monthly" | "quarterly" | "yearly";
    nextRunDate: string;
    endDate?: string | null;
    autoSend: boolean;
  }
) {
  const [row] = await db
    .insert(recurringInvoices)
    .values({
      organizationId: orgId,
      clientId: inv.clientId,
      frequency: p.frequency,
      anchorDay: Number(p.nextRunDate.slice(8)),
      nextRunDate: p.nextRunDate,
      endDate: p.endDate ?? null,
      autoSend: p.autoSend,
      template: toTemplate(inv),
    })
    .returning({ id: recurringInvoices.id });
  return row;
}

export async function updateRecurring(
  id: string,
  orgId: string,
  p: {
    active?: boolean;
    autoSend?: boolean;
    nextRunDate?: string;
    endDate?: string | null;
  }
) {
  const mine = and(
    eq(recurringInvoices.id, id),
    eq(recurringInvoices.organizationId, orgId)
  );
  const [row] = await db.select().from(recurringInvoices).where(mine).limit(1);
  if (!row) return null;
  // Resuming starts from the next date still to come. It must not raise every
  // invoice missed during the pause.
  let next = p.nextRunDate ?? row.nextRunDate;
  if (p.active && !row.active && !p.nextRunDate)
    while (next < isoDay())
      next = nextRunDate(next, row.frequency, row.anchorDay);
  await db
    .update(recurringInvoices)
    .set({
      ...p,
      nextRunDate: next,
      ...(p.nextRunDate ? { anchorDay: Number(p.nextRunDate.slice(8)) } : {}),
      lastError: null,
      updatedAt: new Date(),
    })
    .where(mine);
  return { id };
}

export async function deleteRecurring(id: string, orgId: string) {
  await db
    .delete(recurringInvoices)
    .where(
      and(
        eq(recurringInvoices.id, id),
        eq(recurringInvoices.organizationId, orgId)
      )
    );
  return { success: true };
}

/** Repeating invoices due on or before `today`, across every organization. */
export async function getDueRecurring(today: string, limit = 200) {
  return db
    .select()
    .from(recurringInvoices)
    .where(
      and(
        eq(recurringInvoices.active, true),
        lte(recurringInvoices.nextRunDate, today)
      )
    )
    .orderBy(asc(recurringInvoices.nextRunDate))
    .limit(limit);
}

/**
 * Raise the invoice a series is due and move the series on, in one transaction.
 * The `nextRunDate` check means two overlapping runs can't both raise it.
 * Returns the invoice id, or null if there was nothing left to do.
 */
export async function runRecurring(
  r: typeof recurringInvoices.$inferSelect
): Promise<string | null> {
  return db.transaction(async tx => {
    const next = nextRunDate(r.nextRunDate, r.frequency, r.anchorDay);
    const finished = r.endDate !== null && r.nextRunDate > r.endDate;
    const [claimed] = await tx
      .update(recurringInvoices)
      .set(
        finished
          ? { active: false, updatedAt: new Date() }
          : {
              nextRunDate: next,
              active: r.endDate === null || next <= r.endDate,
              lastError: null,
              updatedAt: new Date(),
            }
      )
      .where(
        and(
          eq(recurringInvoices.id, r.id),
          eq(recurringInvoices.active, true),
          eq(recurringInvoices.nextRunDate, r.nextRunDate)
        )
      )
      .returning({ id: recurringInvoices.id });
    if (!claimed || finished) return null;
    const id = await insertInvoice(
      tx,
      r.organizationId,
      ...fromTemplate(r.clientId, r.template, r.nextRunDate)
    );
    await tx
      .update(recurringInvoices)
      .set({ lastInvoiceId: id })
      .where(eq(recurringInvoices.id, r.id));
    return id;
  });
}

export async function setRecurringError(id: string, message: string) {
  await db
    .update(recurringInvoices)
    .set({ lastError: message })
    .where(eq(recurringInvoices.id, id));
}

/* ── automatic reminders ────────────────────────────────────────────────── */

/** Unpaid, sent invoices in organizations that switched reminders on. */
export async function getRemindable(limit = 2000) {
  return db
    .select({
      id: invoices.id,
      orgId: invoices.organizationId,
      dueDate: invoices.dueDate,
      sentAt: invoices.sentAt,
      days: organizations.reminderDays,
    })
    .from(invoices)
    .innerJoin(organizations, eq(invoices.organizationId, organizations.id))
    .where(
      and(
        eq(organizations.autoReminders, true),
        eq(invoices.remindersEnabled, true),
        inArray(invoices.status, ["sent", "overdue"]),
        // The settings allow reminders from 30 days before to 90 days after.
        sql`${invoices.dueDate} between current_date - 95 and current_date + 31`
      )
    )
    .orderBy(asc(invoices.dueDate))
    .limit(limit);
}

/**
 * Claim a reminder before sending it. False means it has been claimed already,
 * so a repeated run can't email the client twice.
 */
export async function claimReminder(
  orgId: string,
  invoiceId: string,
  key: string
): Promise<boolean> {
  const rows = await db
    .insert(invoiceEvents)
    .values({
      organizationId: orgId,
      invoiceId,
      type: "reminder",
      detail: "Sent automatically",
      dedupeKey: key,
    })
    .onConflictDoNothing()
    .returning({ id: invoiceEvents.id });
  return rows.length > 0;
}

/** The email failed: drop the claim so tomorrow's run can try again. */
export async function releaseReminder(invoiceId: string, key: string) {
  await db
    .delete(invoiceEvents)
    .where(
      and(
        eq(invoiceEvents.invoiceId, invoiceId),
        eq(invoiceEvents.dedupeKey, key)
      )
    );
}

/* ── dashboard & jobs ───────────────────────────────────────────────────── */

/**
 * Money figures are in the workspace's own currency: adding pounds to dollars
 * gives a number that means nothing. Others are listed in `otherCurrencies`.
 */
export async function getDashboardStats(orgId: string) {
  const org = await getOrganization(orgId);
  const currency = org.defaultCurrency;
  const owed = sql`(${invoices.total} - ${invoices.amountPaid})`;
  const open = sql`${invoices.status} in ('sent', 'overdue')`;
  const late = sql`(current_date - ${invoices.dueDate})`;
  const sumOwed = (when: ReturnType<typeof sql>) =>
    sql<string>`coalesce(sum(${owed}) filter (where ${open} and ${when}), 0)`;

  const [byCurrency, [counts], months, [received], clientCount] =
    await Promise.all([
      db
        .select({
          currency: invoices.currency,
          outstanding: sumOwed(sql`true`),
          notDue: sumOwed(sql`${late} <= 0`),
          late30: sumOwed(sql`${late} between 1 and 30`),
          late60: sumOwed(sql`${late} between 31 and 60`),
          lateOver60: sumOwed(sql`${late} > 60`),
        })
        .from(invoices)
        .where(eq(invoices.organizationId, orgId))
        .groupBy(invoices.currency),
      db
        .select({
          draftCount: sql<number>`(count(*) filter (where ${invoices.status} = 'draft'))::int`,
          overdueCount: sql<number>`(count(*) filter (where ${invoices.status} = 'overdue'))::int`,
          paidCount: sql<number>`(count(*) filter (where ${invoices.status} = 'paid'))::int`,
          invoiceCount: sql<number>`count(*)::int`,
          daysToPay: sql<
            number | null
          >`round(avg(greatest(${invoices.paidAt}::date - ${invoices.sentAt}::date, 0)) filter (where ${invoices.status} = 'paid' and ${invoices.sentAt} is not null))::int`,
        })
        .from(invoices)
        .where(eq(invoices.organizationId, orgId)),
      db
        .select({
          month: sql<string>`to_char(${payments.paidOn}, 'YYYY-MM')`,
          amount: sql<string>`sum(${payments.amount})`,
        })
        .from(payments)
        .where(
          and(
            eq(payments.organizationId, orgId),
            eq(payments.status, "succeeded"),
            eq(payments.currency, currency),
            sql`${payments.paidOn} >= date_trunc('month', current_date) - interval '11 months'`
          )
        )
        .groupBy(sql`1`),
      db
        .select({ total: sql<string>`coalesce(sum(${payments.amount}), 0)` })
        .from(payments)
        .where(
          and(
            eq(payments.organizationId, orgId),
            eq(payments.status, "succeeded"),
            eq(payments.currency, currency)
          )
        ),
      getClientCount(orgId),
    ]);

  const home = byCurrency.find(c => c.currency === currency);
  const paidIn = new Map(months.map(m => [m.month, Number(m.amount)]));
  const now = new Date();
  return {
    currency,
    totalRevenue: Number(received?.total ?? 0),
    outstanding: Number(home?.outstanding ?? 0),
    aging: {
      notDue: Number(home?.notDue ?? 0),
      late30: Number(home?.late30 ?? 0),
      late60: Number(home?.late60 ?? 0),
      lateOver60: Number(home?.lateOver60 ?? 0),
    },
    otherCurrencies: byCurrency
      .filter(c => c.currency !== currency && Number(c.outstanding) > 0)
      .map(c => ({ currency: c.currency, outstanding: Number(c.outstanding) })),
    // Twelve months, oldest first, including the ones with nothing in them.
    monthly: Array.from({ length: 12 }, (_, i) => {
      const month = isoDay(
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i))
      ).slice(0, 7);
      return { month, amount: paidIn.get(month) ?? 0 };
    }),
    daysToPay: counts?.daysToPay ?? null,
    draftCount: counts?.draftCount ?? 0,
    overdueCount: counts?.overdueCount ?? 0,
    paidCount: counts?.paidCount ?? 0,
    invoiceCount: counts?.invoiceCount ?? 0,
    clientCount,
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
