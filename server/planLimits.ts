import { TRPCError } from "@trpc/server";
import { limitsFor } from "../shared/plans";
import { billingEnabled } from "./billing";
import * as db from "./db";

/**
 * Free-plan limits. They only apply while Pro can actually be bought, so nobody
 * is ever stopped without a way to carry on.
 */
export async function assertWithinPlan(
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
