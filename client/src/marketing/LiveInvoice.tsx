import { useState } from "react";
import { InvoiceDocument } from "@/components/InvoiceDocument";
import { localDay } from "@/lib/format";
import { cn } from "@/lib/utils";

const box =
  "h-11 w-full rounded-[var(--radius-action)] border border-[var(--mkt-hairline-strong)] bg-[var(--mkt-canvas)] px-3 text-[16px] text-[var(--mkt-ink)] focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]";
const label = "mb-1.5 block text-[13px] text-[var(--mkt-ink-subtle)]";

/**
 * A working invoice on the home page: the same document and the same sums as the
 * app. Nothing typed here leaves the browser.
 */
export function LiveInvoice() {
  const [what, setWhat] = useState("Wedding film, full day");
  const [price, setPrice] = useState("2400");
  const [deposit, setDeposit] = useState(false);
  const [vat, setVat] = useState(true);
  const amount = Math.min(Math.max(Number(price) || 0, 0), 1_000_000);
  const total = Math.round(amount * (vat ? 1.2 : 1) * 100) / 100;

  return (
    <div>
      <div className="grid grid-cols-[1fr_120px] gap-3">
        <div className="min-w-0">
          <label className={label} htmlFor="try-what">
            What did you do?
          </label>
          <input
            id="try-what"
            className={box}
            maxLength={80}
            value={what}
            onChange={e => setWhat(e.target.value)}
          />
        </div>
        <div>
          <label className={label} htmlFor="try-price">
            Price (£)
          </label>
          <input
            id="try-price"
            className={cn(box, "tabular-nums")}
            type="number"
            inputMode="decimal"
            min={0}
            max={1000000}
            value={price}
            onChange={e => setPrice(e.target.value)}
          />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[14px] text-[var(--mkt-ink-muted)]">
        {(
          [
            ["Add VAT", vat, setVat],
            ["Take off a 25% deposit", deposit, setDeposit],
          ] as const
        ).map(([text, on, set]) => (
          <label key={text} className="flex min-h-8 items-center gap-2.5">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--accent)]"
              checked={on}
              onChange={e => set(e.target.checked)}
            />
            {text}
          </label>
        ))}
      </div>
      <div className="mt-5" aria-live="off">
        <InvoiceDocument
          seller={{
            name: "North Light Studio",
            address: "12 Example Street\nLondon",
            paymentDetails: "Sort code 00-00-00, account 00000000",
          }}
          invoice={{
            number: "INV-2026-001",
            status: "sent",
            currency: "GBP",
            issueDate: localDay(),
            dueDate: localDay(14),
            taxRate: vat ? 20 : 0,
            amountPaid: deposit ? Math.round(total * 25) / 100 : 0,
            clientName: "Rosie Hart",
            clientEmail: "rosie@example.com",
            lineItems: [{ description: what, quantity: 1, unitPrice: amount }],
          }}
        />
      </div>
    </div>
  );
}
