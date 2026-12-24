/**
 * HermiteFlow's plans — the single source of truth for prices and limits.
 * The pricing page, the billing screen and the server's limit checks all read
 * this file, so the site cannot advertise something the product doesn't do.
 */
export type PlanId = "starter" | "pro";
export type BillingInterval = "monthly" | "annual";

export const FREE_CLIENT_LIMIT = 5;
export const FREE_INVOICES_PER_MONTH = 20;

export const PRO_PRICE = {
  /** £ per month, billed monthly. */
  monthly: 12,
  /** £ per year, billed once: two months free. */
  annual: 120,
} as const;

export type PlanLimits = {
  clients: number | null;
  invoicesPerMonth: number | null;
};

/** Limits for a stored plan value. `business` is a legacy tier: unlimited. */
export function limitsFor(plan: string): PlanLimits {
  return plan === "starter"
    ? { clients: FREE_CLIENT_LIMIT, invoicesPerMonth: FREE_INVOICES_PER_MONTH }
    : { clients: null, invoicesPerMonth: null };
}
