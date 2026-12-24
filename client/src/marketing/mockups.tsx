import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/*
 * Illustrations of the HermiteFlow app with sample data. Show only what the
 * product really does: no feature may appear here before it exists.
 */
export function Panel({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "mkt-panel rounded-[var(--radius-surface)] p-5 text-left sm:p-7",
        className
      )}
    >
      {children}
    </div>
  );
}

/** An enquiry on its way to becoming an invoice. */
export function BookingToInvoiceMock({ className }: { className?: string }) {
  const stages = ["New", "Contacted", "Quoted", "Confirmed", "Completed"];
  const at = 3;
  return (
    <Panel className={className}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[17px] font-semibold text-[var(--mkt-ink)]">
          Rosie Hart
        </span>
        <span className="font-mono text-[15px] text-[var(--mkt-ink)]">
          £2,850.00
        </span>
      </div>
      <p className="mt-1 text-[13px] text-[var(--mkt-ink-subtle)]">
        Wedding photography, full day. From your website.
      </p>
      <ol className="mt-6 grid grid-cols-5 gap-1.5">
        {stages.map((stage, i) => (
          <li key={stage} className="min-w-0">
            <div
              className="h-1"
              style={{
                background:
                  i <= at ? "var(--accent)" : "var(--mkt-hairline-strong)",
              }}
            />
            <span
              className={cn(
                "mt-2 block truncate text-[10px] sm:text-[12px]",
                i === at
                  ? "text-[var(--mkt-ink)]"
                  : "text-[var(--mkt-ink-subtle)]"
              )}
            >
              {stage}
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--mkt-hairline)] pt-5 text-[13px]">
        <span className="font-mono text-[var(--mkt-ink)]">INV-2026-185</span>
        <span className="text-[var(--mkt-ink-subtle)]">
          £2,850.00 + £570.00 VAT
        </span>
        <span className="text-[var(--accent)]">Sent</span>
      </div>
    </Panel>
  );
}
