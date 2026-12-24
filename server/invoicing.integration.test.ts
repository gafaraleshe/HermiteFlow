/**
 * The invoicing engine against a real Postgres. Skipped unless
 * TEST_DATABASE_URL names a throwaway database with drizzle/pg/apply.sql
 * applied:
 *
 *   TEST_DATABASE_URL=postgres://… pnpm test
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
const send = vi.hoisted(() => vi.fn(async (_mail: unknown) => {}));
vi.mock("./emailService", () => ({ sendInvoiceEmail: send }));

const DAY = 86_400_000;
const iso = (offset = 0) =>
  new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

describe.skipIf(!url)("invoicing on Postgres", () => {
  let db: typeof import("./db");
  let appRouter: typeof import("./routers").appRouter;
  let runDailyJob: typeof import("./dailyJob").runDailyJob;
  let orgId: string;
  let clientId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    vi.resetModules();
    db = await import("./db");
    ({ appRouter } = await import("./routers"));
    ({ runDailyJob } = await import("./dailyJob"));
  });

  beforeEach(async () => {
    send.mockReset();
    send.mockResolvedValue(undefined);
    const user = {
      id: `user_${Math.random().toString(36).slice(2)}`,
      email: "t@example.com",
    };
    orgId = (await db.resolveActiveContext(user)).organizationId;
    clientId = (
      await db.createClient(orgId, { name: "Ada", email: "ada@example.com" })
    ).id;
  });

  const caller = (org = orgId) =>
    appRouter.createCaller({
      user: { id: "u", email: "t@example.com", fullName: "T" },
      active: {
        userId: "u",
        organizationId: org,
        organizationName: "O",
        role: "owner",
      },
    } as never);
  const visitor = () =>
    appRouter.createCaller({ user: null, active: null } as never);

  const make = async (over: Record<string, unknown> = {}) =>
    (await caller().invoice.create({
      clientId,
      issueDate: Date.now(),
      dueDate: Date.now() + 30 * DAY,
      vatRate: 20,
      lineItems: [{ description: "Film", quantity: 1, unitPrice: 100 }],
      ...over,
    } as never))!;

  it("takes a deposit, then the balance", async () => {
    const inv = await make();
    let now = await caller().invoice.recordPayment({
      invoiceId: inv.id,
      amount: 50,
      method: "bank_transfer",
    });
    expect(now).toMatchObject({ status: "sent", balance: 70 });
    await expect(
      caller().invoice.recordPayment({ invoiceId: inv.id, amount: 71 })
    ).rejects.toThrow(/still owed/);
    now = await caller().invoice.recordPayment({
      invoiceId: inv.id,
      amount: 70,
    });
    expect(now).toMatchObject({ status: "paid", balance: 0 });
    await caller().invoice.deletePayment({ id: now!.payments[1].id });
    expect(await db.getInvoiceById(inv.id, orgId)).toMatchObject({
      status: "sent",
      balance: 70,
      paidAt: null,
    });
  });

  it("can't be overpaid by two people at once", async () => {
    const inv = await make();
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        caller().invoice.updateStatus({ id: inv.id, status: "paid" })
      )
    );
    expect(results.some(r => r.status === "fulfilled")).toBe(true);
    const after = (await db.getInvoiceById(inv.id, orgId))!;
    expect(after.payments).toHaveLength(1);
    expect(after.amountPaid).toBe("120.00");
  });

  it("gives every invoice its own number under load", async () => {
    const made = await Promise.all(Array.from({ length: 12 }, () => make()));
    expect(new Set(made.map(i => i.number)).size).toBe(12);
  });

  it("stores discounts and mixed VAT, and keeps them when edited", async () => {
    const inv = await make({
      discountType: "percent",
      discountValue: 10,
      lineItems: [
        { description: "Film", quantity: 1, unitPrice: 100 },
        { description: "Album", quantity: 1, unitPrice: 50, taxRate: 0 },
      ],
    });
    expect(inv).toMatchObject({
      subtotal: "150.00",
      discountAmount: "15.00",
      taxAmount: "18.00",
      total: "153.00",
    });
    const edited = await caller().invoice.update({ id: inv.id, notes: "Hi" });
    expect(edited).toMatchObject({ total: "153.00", notes: "Hi" });
    const none = await caller().invoice.update({
      id: inv.id,
      discountType: null,
      notes: null,
    });
    expect(none).toMatchObject({ total: "170.00", notes: null });
  });

  it("keeps issued numbers: void, never delete", async () => {
    const inv = await make();
    await caller().invoice.updateStatus({ id: inv.id, status: "sent" });
    await expect(caller().invoice.delete({ id: inv.id })).rejects.toThrow(
      /Void/
    );
    await caller().invoice.updateStatus({ id: inv.id, status: "void" });
    await expect(
      caller().invoice.recordPayment({ invoiceId: inv.id, amount: 1 })
    ).rejects.toThrow(/void/);
    await expect(
      caller().invoice.updateStatus({ id: inv.id, status: "sent" })
    ).rejects.toThrow(/void/);
  });

  it("shows a client their invoice, and nothing else", async () => {
    const inv = await make();
    const token = inv.publicToken;
    await expect(visitor().publicInvoice.get({ token })).rejects.toThrow(
      /not found/
    );
    await caller().invoice.updateStatus({ id: inv.id, status: "sent" });
    const seen = await visitor().publicInvoice.get({ token });
    expect(seen.invoice.number).toBe(inv.number);
    const text = JSON.stringify(seen);
    for (const secret of [inv.id, orgId, clientId, token])
      expect(text).not.toContain(secret);
    await visitor().publicInvoice.viewed({ token });
    await visitor().publicInvoice.viewed({ token });
    await caller().publicInvoice.viewed({ token });
    expect((await db.getInvoiceById(inv.id, orgId))!.viewCount).toBe(2);
    const events = await caller().invoice.events({ id: inv.id });
    expect(events.filter(e => e.type === "viewed")).toHaveLength(1);
  });

  it("keeps workspaces apart", async () => {
    const inv = await make();
    await caller().invoice.updateStatus({ id: inv.id, status: "paid" });
    const other = (
      await db.resolveActiveContext({
        id: `user_${Math.random()}`,
        email: "o@example.com",
      })
    ).organizationId;
    const c = caller(other);
    const paid = (await db.getInvoiceById(inv.id, orgId))!;
    await expect(c.invoice.getById({ id: inv.id })).rejects.toThrow();
    await expect(c.invoice.duplicate({ id: inv.id })).rejects.toThrow();
    await expect(
      c.invoice.recordPayment({ invoiceId: inv.id, amount: 1 })
    ).rejects.toThrow();
    await expect(
      c.invoice.deletePayment({ id: paid.payments[0].id })
    ).rejects.toThrow();
    expect(await c.invoice.events({ id: inv.id })).toEqual([]);
    expect((await c.dashboard.stats()).totalRevenue).toBe(0);
  });

  it("raises a repeating invoice once, however often the job runs", async () => {
    const inv = await make({ reference: "PO-9" });
    const series = await caller().recurring.create({
      invoiceId: inv.id,
      frequency: "monthly",
      nextRunDate: iso(1),
      autoSend: true,
    });
    const now = new Date(Date.now() + DAY);
    await Promise.all([runDailyJob({ now }), runDailyJob({ now })]);
    await runDailyJob({ now });
    const all = await db.getInvoices(orgId, {});
    expect(all).toHaveLength(2);
    const copy = all.find(i => i.id !== inv.id)!;
    expect(copy).toMatchObject({
      status: "sent",
      reference: "PO-9",
      total: "120.00",
      issueDate: iso(1),
      dueDate: iso(31),
    });
    expect(send).toHaveBeenCalledTimes(1);
    const [row] = await caller().recurring.list();
    expect(row).toMatchObject({ id: series.id, lastInvoiceId: copy.id });
    expect(row.nextRunDate > iso(1)).toBe(true);
  });

  it("skips what was missed while a series was paused", async () => {
    const inv = await make();
    const { id } = await caller().recurring.create({
      invoiceId: inv.id,
      frequency: "weekly",
      nextRunDate: iso(1),
    });
    await caller().recurring.update({ id, active: false });
    const { db: raw } = await import("./db/client");
    const { recurringInvoices } = await import("./db/schema");
    const { eq } = await import("drizzle-orm");
    await raw
      .update(recurringInvoices)
      .set({ nextRunDate: iso(-20) })
      .where(eq(recurringInvoices.id, id));
    await caller().recurring.update({ id, active: true });
    expect((await caller().recurring.list())[0].nextRunDate).toBe(iso(1));
  });

  it("sends a reminder once, and tries again if the email failed", async () => {
    await caller().organization.updateSettings({
      autoReminders: true,
      reminderDays: [3],
    });
    const inv = await make({
      issueDate: Date.now() - 33 * DAY,
      dueDate: Date.now() - 3 * DAY,
    });
    const { db: raw } = await import("./db/client");
    const { invoices } = await import("./db/schema");
    const { eq } = await import("drizzle-orm");
    await caller().invoice.updateStatus({ id: inv.id, status: "sent" });
    await raw
      .update(invoices)
      .set({ sentAt: new Date(Date.now() - 33 * DAY) })
      .where(eq(invoices.id, inv.id));

    send.mockRejectedValue(new Error("down"));
    await runDailyJob();
    send.mockClear();
    send.mockResolvedValue(undefined);
    await Promise.all([runDailyJob(), runDailyJob()]);
    await runDailyJob();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ reminder: true });
  });

  it("adds up the dashboard in one currency, net of part payments", async () => {
    const late = await make({ dueDate: Date.now() - 5 * DAY });
    await caller().invoice.recordPayment({ invoiceId: late.id, amount: 20 });
    const usd = await make({ currency: "USD" });
    await caller().invoice.updateStatus({ id: usd.id, status: "sent" });
    await make(); // a draft isn't owed
    const s = await caller().dashboard.stats();
    expect(s).toMatchObject({
      currency: "GBP",
      totalRevenue: 20,
      outstanding: 100,
      overdueCount: 1,
      draftCount: 1,
      aging: { notDue: 0, late30: 100 },
      otherCurrencies: [{ currency: "USD", outstanding: 120 }],
    });
    expect(s.monthly).toHaveLength(12);
    expect(s.monthly[11].amount).toBe(20);
  });
});
