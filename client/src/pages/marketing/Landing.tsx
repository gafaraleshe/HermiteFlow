import { getSignupUrl } from "@/const";
import { Container, MButton } from "@/marketing/primitives";
import {
  BookingToInvoiceMock,
  InvoiceComposerMock,
  ProductDashboardMock,
} from "@/marketing/mockups";
import {
  FREE_CLIENT_LIMIT,
  FREE_INVOICES_PER_MONTH,
  PRO_PRICE,
} from "@shared/plans";
import { motion, useReducedMotion } from "motion/react";
import { GridOverlay } from "@/brand/primitives";

const steps = [
  {
    title: "An enquiry arrives",
    body: "Your booking site sends it over, or you add it yourself. It joins your pipeline with the date, the job and the quote.",
  },
  {
    title: "It becomes an invoice",
    body: "The client, the amount and the VAT are filled in. Check it, change anything, and it has the next invoice number.",
  },
  {
    title: "You send it",
    body: "The client gets an email with the PDF and how to pay you. If they're late, one click sends a reminder.",
  },
];

export default function Landing() {
  const reduce = useReducedMotion();
  const rise = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: 0.6,
            delay,
            ease: [0.22, 1, 0.36, 1] as const,
          },
        };
  return (
    <>
      {/* ===== Hero ===== */}
      <section className="relative overflow-hidden">
        <GridOverlay />
        <Container className="relative pb-[clamp(48px,7vw,90px)] pt-[clamp(56px,8vw,110px)]">
          <motion.div className="flex flex-col items-start" {...rise(0)}>
            <h1 className="mkt-display max-w-[16ch] text-[clamp(34px,6.4vw,70px)] text-[var(--mkt-ink)]">
              Turn the booking into a{" "}
              <em className="not-italic text-[var(--accent)]">paid invoice</em>
            </h1>
            <p className="mt-6 max-w-[52ch] text-[18px] leading-relaxed text-[var(--mkt-ink-subtle)]">
              Bookings, clients and invoices in one place, for photographers,
              filmmakers and small studios.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <MButton size="lg" href={getSignupUrl()}>
                Create free account
              </MButton>
              <MButton variant="secondary" size="lg" href="/pricing">
                See pricing
              </MButton>
            </div>
            <p className="mt-5 text-[14px] text-[var(--mkt-ink-subtle)]">
              Free for {FREE_CLIENT_LIMIT} clients and {FREE_INVOICES_PER_MONTH}{" "}
              invoices a month. No card needed.
            </p>
          </motion.div>

          <motion.div
            className="relative mx-auto mt-16 max-w-[1080px]"
            {...rise(0.15)}
          >
            <ProductDashboardMock />
          </motion.div>
        </Container>
      </section>

      {/* ===== How it works ===== */}
      <section className="border-t border-[var(--mkt-hairline)] py-20 sm:py-28">
        <Container className="grid items-start gap-12 lg:grid-cols-2 lg:gap-20">
          <div>
            <h2 className="mkt-display max-w-[16ch] text-[clamp(28px,4vw,44px)] text-[var(--mkt-ink)]">
              Type it once, not three times
            </h2>
            <ol className="mt-10 divide-y divide-[var(--mkt-hairline)] border-y border-[var(--mkt-hairline)]">
              {steps.map((s, i) => (
                <li key={s.title} className="grid grid-cols-[40px_1fr] py-6">
                  <span className="pt-0.5 font-mono text-[14px] text-[var(--accent)]">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-[18px] font-medium text-[var(--mkt-ink)]">
                      {s.title}
                    </h3>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--mkt-ink-subtle)]">
                      {s.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="min-w-0 space-y-5 lg:sticky lg:top-24">
            <BookingToInvoiceMock />
            <InvoiceComposerMock />
          </div>
        </Container>
      </section>

      {/* ===== Price ===== */}
      <section className="border-t border-[var(--mkt-hairline)] py-20 pb-28">
        <Container className="flex flex-col items-start gap-8 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="mkt-display max-w-[18ch] text-[clamp(28px,4.5vw,46px)] text-[var(--mkt-ink)]">
              Free until you&apos;re busy, then £{PRO_PRICE.monthly} a month
            </h2>
            <p className="mt-4 max-w-[50ch] text-[17px] text-[var(--mkt-ink-subtle)]">
              Pro removes the limits on clients and invoices. We never take a
              cut of what you&apos;re paid.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <MButton size="lg" href={getSignupUrl()}>
              Create free account
            </MButton>
            <MButton variant="secondary" size="lg" href="/login">
              Sign in
            </MButton>
          </div>
        </Container>
      </section>
    </>
  );
}
