import { useState } from "react";
import { Check } from "lucide-react";
import {
  FREE_CLIENT_LIMIT,
  FREE_INVOICES_PER_MONTH,
  PRO_PRICE,
  type BillingInterval,
} from "@shared/plans";
import { getSignupUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { Container, MButton } from "@/marketing/primitives";

/** Both plans have every feature; Pro removes the limits. */
const included = [
  "Branded invoices with VAT, discounts and PDF",
  "Online invoice page that shows when it's opened",
  "Automatic reminders and repeating invoices",
  "Deposits, part payments and fifteen currencies",
  "Bookings that turn into invoices in one step",
  "API keys for your booking site",
];

const faqs = [
  {
    q: "What counts towards the free limits?",
    a: `Clients saved in your workspace, up to ${FREE_CLIENT_LIMIT}, and invoices created since the 1st of the month, up to ${FREE_INVOICES_PER_MONTH}. Bookings don't count.`,
  },
  {
    q: "What happens if I cancel Pro?",
    a: "You keep Pro until the end of the period you've paid for, then move to the free plan. Nothing is deleted: you can still open, download and send everything you made.",
  },
  {
    q: "Can my clients pay the invoice online?",
    a: "Yes, through your own payment page. Add a Stripe, PayPal, SumUp or bank payment link in Settings and it becomes a Pay now button on every invoice. You record the payment when it arrives, and we take no cut of it.",
  },
  {
    q: "Which currencies can I invoice in?",
    a: "Pounds, euros, US dollars and twelve more. Your dashboard adds up your main currency and lists the others separately.",
  },
];

export default function Pricing() {
  const [interval, setInterval] = useState<BillingInterval>("annual");
  const { data } = trpc.billing.available.useQuery(undefined, {
    retry: false,
    staleTime: Infinity,
  });
  const onSale = data?.enabled === true;
  const annual = interval === "annual";
  const saving = PRO_PRICE.monthly * 12 - PRO_PRICE.annual;

  return (
    <>
      <section className="pt-16 pb-20 sm:pt-24">
        <Container>
          <h1 className="mkt-display max-w-[16ch] text-[clamp(36px,6vw,60px)] text-[var(--mkt-ink)]">
            Free to start. £{PRO_PRICE.monthly} when you outgrow it.
          </h1>
          <p className="mt-5 max-w-[54ch] text-[17px] leading-relaxed text-[var(--mkt-ink-subtle)]">
            Both plans have every feature. Pro takes the limits off.
          </p>

          <div
            role="group"
            aria-label="Billing period"
            className="mt-10 inline-flex border border-[var(--mkt-hairline-strong)] p-1"
          >
            {(["monthly", "annual"] as const).map(option => (
              <button
                key={option}
                type="button"
                aria-pressed={interval === option}
                onClick={() => setInterval(option)}
                className={cn(
                  "px-4 py-2 text-[14px] transition-colors",
                  interval === option
                    ? "bg-[var(--mkt-ink)] text-[var(--mkt-canvas)]"
                    : "text-[var(--mkt-ink-subtle)] hover:text-[var(--mkt-ink)]"
                )}
              >
                {option === "monthly" ? "Monthly" : `Yearly, save £${saving}`}
              </button>
            ))}
          </div>

          <div className="mt-6 grid border border-[var(--mkt-hairline-strong)] md:grid-cols-2">
            <div className="flex flex-col p-7 sm:p-10">
              <h2 className="text-[20px] font-semibold text-[var(--mkt-ink)]">
                Starter
              </h2>
              <p className="mt-6 text-[52px] font-semibold leading-none tracking-[-0.04em] text-[var(--mkt-ink)]">
                £0
              </p>
              <p className="mt-3 text-[14px] text-[var(--mkt-ink-subtle)]">
                Free for as long as you like. No card.
              </p>
              <p className="mt-8 text-[17px] text-[var(--mkt-ink)]">
                {FREE_CLIENT_LIMIT} clients, {FREE_INVOICES_PER_MONTH} invoices
                a month
              </p>
              <div className="mt-8 md:mt-auto md:pt-10">
                <MButton
                  variant="secondary"
                  size="lg"
                  className="w-full"
                  href={getSignupUrl()}
                >
                  Create free account
                </MButton>
              </div>
            </div>
            <div className="flex flex-col border-t border-[var(--mkt-hairline-strong)] bg-[var(--mkt-surface-1)] p-7 sm:p-10 md:border-t-0 md:border-l">
              <h2 className="text-[20px] font-semibold text-[var(--accent)]">
                Pro
              </h2>
              <p className="mt-6 flex items-baseline gap-2 text-[var(--mkt-ink)]">
                <span className="text-[52px] font-semibold leading-none tracking-[-0.04em]">
                  £{annual ? PRO_PRICE.annual / 12 : PRO_PRICE.monthly}
                </span>
                <span className="text-[16px] text-[var(--mkt-ink-subtle)]">
                  a month
                </span>
              </p>
              <p className="mt-3 text-[14px] text-[var(--mkt-ink-subtle)]">
                {annual
                  ? `£${PRO_PRICE.annual} billed once a year. Cancel any time.`
                  : "Billed monthly. Cancel any time."}
              </p>
              <p className="mt-8 text-[17px] text-[var(--mkt-ink)]">
                Unlimited clients and invoices
              </p>
              <div className="mt-8 md:mt-auto md:pt-10">
                <MButton
                  size="lg"
                  className="w-full"
                  href={onSale ? "/settings/billing" : getSignupUrl()}
                >
                  {onSale ? "Get Pro" : "Start free"}
                </MButton>
                {data && !onSale && (
                  <p className="mt-3 text-[14px] text-[var(--mkt-ink-subtle)]">
                    Pro isn&apos;t on sale yet. Until it is, every account is
                    free with no limits.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-[1fr_2fr]">
            <h2 className="text-[17px] font-medium text-[var(--mkt-ink)]">
              On both plans
            </h2>
            <ul className="grid gap-x-10 gap-y-3 sm:grid-cols-2">
              {included.map(f => (
                <li
                  key={f}
                  className="flex gap-3 text-[15px] text-[var(--mkt-ink-muted)]"
                >
                  <Check className="mt-1 h-4 w-4 shrink-0 text-[var(--accent)]" />
                  {f}
                </li>
              ))}
            </ul>
          </div>
        </Container>
      </section>

      <section className="border-t border-[var(--mkt-hairline)] py-20 pb-28">
        <Container className="grid gap-10 md:grid-cols-[1fr_2fr]">
          <h2 className="mkt-display text-[clamp(26px,3.4vw,36px)] text-[var(--mkt-ink)]">
            Before you decide
          </h2>
          <dl className="divide-y divide-[var(--mkt-hairline)]">
            {faqs.map(f => (
              <div key={f.q} className="py-6 first:pt-0">
                <dt className="text-[17px] font-medium text-[var(--mkt-ink)]">
                  {f.q}
                </dt>
                <dd className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-[var(--mkt-ink-subtle)]">
                  {f.a}
                </dd>
              </div>
            ))}
          </dl>
        </Container>
      </section>
    </>
  );
}
