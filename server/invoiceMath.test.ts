import { describe, expect, it } from "vitest";
import {
  balanceDue,
  invoiceTotals,
  issuedStatus,
  nextRunDate,
  reminderDue,
  toPence,
} from "../shared/invoiceMath";
import { csvCell } from "./csv";
import { createInvoiceSchema, recordPaymentSchema } from "../shared/validation";

const line = (unitPrice: number, quantity = 1, taxRate?: number) => ({
  unitPrice,
  quantity,
  taxRate,
});

describe("invoice totals", () => {
  it("rounds halves up where floating point would not", () => {
    expect(toPence(1.005)).toBe(101);
    expect(toPence(8.165)).toBe(817);
    expect(invoiceTotals([line(0.1, 3)], { taxRate: 0 }).total).toBe(0.3);
    expect(invoiceTotals([line(1.15, 0.5)], { taxRate: 0 }).total).toBe(0.58);
  });
  it("takes the discount off before VAT", () => {
    const t = invoiceTotals([line(100)], {
      taxRate: 20,
      discountType: "percent",
      discountValue: 10,
    });
    expect(t).toMatchObject({ discountAmount: 10, taxAmount: 18, total: 108 });
  });
  it("charges each line its own VAT rate", () => {
    const t = invoiceTotals([line(100), line(50, 1, 5), line(10, 1, 0)], {
      taxRate: 20,
    });
    expect(t.taxes).toEqual([
      { rate: 20, net: 100, tax: 20 },
      { rate: 5, net: 50, tax: 2.5 },
      { rate: 0, net: 10, tax: 0 },
    ]);
    expect(t.total).toBe(182.5);
  });
  it("shares a discount between rates without losing a penny", () => {
    const t = invoiceTotals(
      [line(33.33), line(33.33, 1, 5), line(33.34, 1, 0)],
      {
        taxRate: 20,
        discountType: "amount",
        discountValue: 10,
      }
    );
    const net = t.taxes.reduce((sum, x) => sum + toPence(x.net), 0);
    expect(net).toBe(9000);
  });
  it("never discounts below zero", () => {
    const t = invoiceTotals([line(50)], {
      taxRate: 20,
      discountType: "amount",
      discountValue: 80,
    });
    expect(t).toMatchObject({ discountAmount: 50, total: 0 });
  });
  it("adds up for random invoices", () => {
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 500; i++) {
      const lines = Array.from({ length: 1 + rand(8) }, () =>
        line(rand(100000) / 100, 1 + rand(900) / 100, [0, 5, 20][rand(3)])
      );
      const t = invoiceTotals(lines, {
        taxRate: 20,
        discountType: rand(2) ? "percent" : "amount",
        discountValue: rand(10000) / 100,
      });
      const p = toPence;
      expect(t.lineAmounts.reduce((s, a) => s + p(a), 0)).toBe(p(t.subtotal));
      expect(t.taxes.reduce((s, x) => s + p(x.net), 0)).toBe(
        p(t.subtotal) - p(t.discountAmount)
      );
      expect(p(t.total)).toBe(
        p(t.subtotal) - p(t.discountAmount) + p(t.taxAmount)
      );
      expect(t.taxes.every(x => x.net >= 0)).toBe(true);
    }
  });
});

describe("payment status", () => {
  it("follows the balance, then the due date", () => {
    expect(balanceDue("120.00", "50.10")).toBe(69.9);
    expect(issuedStatus(100, 100, "2026-01-01", "2026-06-01")).toBe("paid");
    expect(issuedStatus(100, 99.99, "2026-01-01", "2026-06-01")).toBe(
      "overdue"
    );
    // Due today is not late yet.
    expect(issuedStatus(100, 0, "2026-06-01", "2026-06-01")).toBe("sent");
  });
});

describe("repeating dates", () => {
  it("returns to the 31st after a short month", () => {
    expect(nextRunDate("2027-01-31", "monthly", 31)).toBe("2027-02-28");
    expect(nextRunDate("2027-02-28", "monthly", 31)).toBe("2027-03-31");
  });
  it("crosses years and leap days", () => {
    expect(nextRunDate("2026-12-28", "weekly", 28)).toBe("2027-01-04");
    expect(nextRunDate("2026-11-30", "quarterly", 30)).toBe("2027-02-28");
    expect(nextRunDate("2028-02-29", "yearly", 29)).toBe("2029-02-28");
  });
});

describe("reminders", () => {
  const p = {
    days: [-3, 3, 10],
    dueDate: "2026-06-10",
    sentOn: "2026-05-01",
  };
  it("sends on its day, and catches up a day or two late", () => {
    expect(reminderDue({ ...p, today: "2026-06-07" })).toBe(-3);
    expect(reminderDue({ ...p, today: "2026-06-15" })).toBe(3);
    expect(reminderDue({ ...p, today: "2026-06-06" })).toBeNull();
  });
  it("doesn't chase old debts the day it is switched on", () => {
    expect(reminderDue({ ...p, today: "2026-08-01" })).toBeNull();
  });
  it("doesn't chase an invoice for time before it was sent", () => {
    expect(
      reminderDue({ ...p, sentOn: "2026-06-08", today: "2026-06-08" })
    ).toBeNull();
  });
});

describe("CSV export", () => {
  it("quotes, and won't let a client's name run as a formula", () => {
    expect(csvCell('Smith, "J"')).toBe('"Smith, ""J"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("-12.50")).toBe("-12.50");
    expect(csvCell(null)).toBe("");
  });
});

describe("input rules", () => {
  const base = {
    clientId: "11111111-1111-4111-8111-111111111111",
    issueDate: 1,
    dueDate: 1,
    lineItems: [{ description: "x", quantity: 1, unitPrice: 1 }],
  };
  it("refuses a discount over 100%", () => {
    const parse = (discountValue: number) =>
      createInvoiceSchema.safeParse({
        ...base,
        discountType: "percent",
        discountValue,
      }).success;
    expect(parse(100)).toBe(true);
    expect(parse(101)).toBe(false);
  });
  it("refuses dates that don't exist", () => {
    const parse = (paidOn: string) =>
      recordPaymentSchema.safeParse({
        invoiceId: base.clientId,
        amount: 1,
        paidOn,
      }).success;
    expect(parse("2026-02-28")).toBe(true);
    expect(parse("2026-02-30")).toBe(false);
    expect(parse("2026-13-40")).toBe(false);
  });
});
