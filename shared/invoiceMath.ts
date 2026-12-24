/**
 * The one place invoice totals are worked out, used by the server (the figures
 * that are stored) and the browser (the live preview), so they always agree.
 *
 * Everything is whole pence. Decimal arithmetic in floating point loses pennies:
 * 1.005 × 100 is 100.49999999999999.
 */
export type DiscountType = "percent" | "amount";

export type PricedLine = {
  quantity: number;
  unitPrice: number;
  /** VAT % for this line. Null or undefined uses the invoice's rate. */
  taxRate?: number | null;
};

export type InvoiceTotals = {
  /** Each line before discount and VAT, in input order. */
  lineAmounts: number[];
  subtotal: number;
  discountAmount: number;
  /** Net and VAT per rate, highest rate first, after the discount. */
  taxes: { rate: number; net: number; tax: number }[];
  taxAmount: number;
  total: number;
};

/** To whole hundredths, rounding halves away from zero. */
export const toPence = (value: number): number => {
  const scaled = Math.abs(value) * 100;
  // Nudge by the number's own precision, so 1.005 counts as a half.
  return Math.sign(value) * Math.round(scaled + scaled * Number.EPSILON * 4);
};
const toPounds = (pence: number) => pence / 100;

/** a × b ÷ c for whole numbers, halves up. BigInt, so large sums stay exact. */
function mulDiv(a: number, b: number, c: number): number {
  const [x, y, z] = [BigInt(a), BigInt(b), BigInt(c)];
  return Number((2n * x * y + z) / (2n * z));
}

export function invoiceTotals(
  lines: PricedLine[],
  opts: {
    taxRate: number;
    discountType?: DiscountType | null;
    discountValue?: number | null;
  }
): InvoiceTotals {
  const amounts = lines.map(l =>
    mulDiv(toPence(l.quantity), toPence(l.unitPrice), 100)
  );
  const subtotal = amounts.reduce((sum, a) => sum + a, 0);

  const wanted =
    opts.discountType === "percent"
      ? mulDiv(subtotal, toPence(opts.discountValue ?? 0), 10_000)
      : opts.discountType === "amount"
        ? toPence(opts.discountValue ?? 0)
        : 0;
  const discount = Math.min(Math.max(wanted, 0), subtotal);

  const byRate = new Map<number, number>();
  lines.forEach((l, i) => {
    const rate = toPence(l.taxRate ?? opts.taxRate);
    byRate.set(rate, (byRate.get(rate) ?? 0) + amounts[i]);
  });

  // VAT is due on the price after discount, so share the discount between the
  // rates in proportion. The last group takes what is left, to the penny.
  const groups = Array.from(byRate.entries()).sort((a, b) => b[0] - a[0]);
  let discountLeft = discount;
  let grossLeft = subtotal;
  const taxes = groups.map(([rate, gross]) => {
    const share = grossLeft > 0 ? mulDiv(discountLeft, gross, grossLeft) : 0;
    discountLeft -= share;
    grossLeft -= gross;
    const net = gross - share;
    return { rate, net, tax: mulDiv(net, rate, 10_000) };
  });
  const tax = taxes.reduce((sum, t) => sum + t.tax, 0);

  return {
    lineAmounts: amounts.map(toPounds),
    subtotal: toPounds(subtotal),
    discountAmount: toPounds(discount),
    taxes: taxes.map(t => ({
      rate: toPounds(t.rate),
      net: toPounds(t.net),
      tax: toPounds(t.tax),
    })),
    taxAmount: toPounds(tax),
    total: toPounds(subtotal - discount + tax),
  };
}

/** What is still owed. Never negative. */
export const balanceDue = (total: number | string, paid: number | string) =>
  toPounds(Math.max(0, toPence(Number(total)) - toPence(Number(paid))));

export type IssuedStatus = "sent" | "overdue" | "paid";

/** The status an issued invoice should have, from its money and its due date. */
export function issuedStatus(
  total: number | string,
  paid: number | string,
  dueDate: string,
  today: string
): IssuedStatus {
  if (balanceDue(total, paid) === 0) return "paid";
  return dueDate < today ? "overdue" : "sent";
}

/* ── currencies ─────────────────────────────────────────────────────────── */

/** Currencies with two decimal places, which is what the maths above assumes. */
export const CURRENCIES = [
  "GBP",
  "EUR",
  "USD",
  "AUD",
  "CAD",
  "NZD",
  "CHF",
  "DKK",
  "NOK",
  "SEK",
  "PLN",
  "AED",
  "GHS",
  "NGN",
  "ZAR",
] as const;

/* ── repeating invoices ─────────────────────────────────────────────────── */

export const FREQUENCIES = [
  "weekly",
  "monthly",
  "quarterly",
  "yearly",
] as const;
export type Frequency = (typeof FREQUENCIES)[number];

/**
 * The date after `from` in the series. `anchorDay` is the day of the month the
 * series started on: a series from the 31st runs on 28 February, then goes back
 * to 31 March instead of drifting to the 28th for good.
 */
export function nextRunDate(
  from: string,
  frequency: Frequency,
  anchorDay: number
): string {
  const [y, m, d] = from.split("-").map(Number);
  if (frequency === "weekly")
    return new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10);
  const months =
    frequency === "monthly" ? 1 : frequency === "quarterly" ? 3 : 12;
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(anchorDay, lastDay)))
    .toISOString()
    .slice(0, 10);
}

/* ── reminders ──────────────────────────────────────────────────────────── */

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** A missed run may catch up this many days late. Older reminders are dropped. */
const REMINDER_GRACE_DAYS = 2;

/**
 * Which reminder, if any, an unpaid invoice should get today. `days` are offsets
 * from the due date: -3 is three days before, 7 is a week late. At most one is
 * due, so switching reminders on never sends a client several at once.
 */
export function reminderDue(p: {
  days: number[];
  dueDate: string;
  today: string;
  /** The day the invoice was sent: it can't be chased before that. */
  sentOn: string;
}): number | null {
  const now = daysBetween(p.dueDate, p.today);
  const sent = daysBetween(p.dueDate, p.sentOn);
  const passed = p.days.filter(
    d => d <= now && now - d <= REMINDER_GRACE_DAYS && d > sent
  );
  return passed.length ? Math.max(...passed) : null;
}
