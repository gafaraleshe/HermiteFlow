/**
 * The once-a-day run: raise repeating invoices, flag late ones, send reminders.
 *
 * Every step can be repeated safely. A series moves to its next date in the same
 * transaction that raises the invoice, and a reminder is claimed in the database
 * before it is sent. Work that doesn't fit in the time is picked up tomorrow.
 */
import { TRPCError } from "@trpc/server";
import { reminderDue } from "../shared/invoiceMath";
import * as db from "./db";
import { emailInvoice } from "./invoiceDelivery";
import { assertWithinPlan } from "./planLimits";

const day = (d: Date) => d.toISOString().slice(0, 10);

export async function runDailyJob(
  opts: { now?: Date; budgetMs?: number } = {}
) {
  const today = day(opts.now ?? new Date());
  const deadline = Date.now() + (opts.budgetMs ?? 45_000);
  const inTime = () => Date.now() < deadline;
  const result = { created: 0, flagged: 0, reminded: 0, failed: 0 };

  for (const series of await db.getDueRecurring(today)) {
    if (!inTime()) break;
    try {
      await assertWithinPlan(series.organizationId, "invoicesPerMonth");
      const invoiceId = await db.runRecurring(series);
      if (!invoiceId) continue;
      result.created++;
      if (series.autoSend)
        await emailInvoice(invoiceId, series.organizationId, {
          automatic: true,
        });
    } catch (err) {
      result.failed++;
      console.error(`[daily] repeating invoice ${series.id}:`, err);
      await db
        .setRecurringError(
          series.id,
          err instanceof TRPCError
            ? err.message
            : "The last invoice couldn't be created. We'll try again tomorrow."
        )
        .catch(() => {});
    }
  }

  result.flagged = await db.flagOverdueInvoicesAllOrgs();

  for (const inv of await db.getRemindable()) {
    if (!inTime()) break;
    const offset = reminderDue({
      days: inv.days,
      dueDate: inv.dueDate,
      today,
      sentOn: day(inv.sentAt ?? new Date(0)),
    });
    if (offset === null) continue;
    // The due date is part of the key: moving it starts a new round.
    const key = `reminder:${offset}:${inv.dueDate}`;
    try {
      if (!(await db.claimReminder(inv.orgId, inv.id, key))) continue;
      try {
        await emailInvoice(inv.id, inv.orgId, {
          reminder: true,
          automatic: true,
        });
        result.reminded++;
      } catch (err) {
        await db.releaseReminder(inv.id, key);
        throw err;
      }
    } catch (err) {
      result.failed++;
      console.error(`[daily] reminder for ${inv.id}:`, err);
    }
  }
  return result;
}
