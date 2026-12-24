import type { ReactNode } from "react";
import { getSignupUrl } from "@/const";
import { Container, MButton } from "@/marketing/primitives";
import {
  BookingToInvoiceMock,
  InvoiceComposerMock,
  ProductDashboardMock,
} from "@/marketing/mockups";

const sections: {
  title: string;
  body: string;
  points: string[];
  visual: ReactNode;
}[] = [
  {
    title: "Invoices that add up",
    body: "Pick a client, add what you did, and the subtotal, VAT and total follow. Numbers run in order for your workspace.",
    points: [
      "Set your usual VAT rate once, change it on any invoice",
      "PDF with your business name, address, VAT number and payment details",
      "Emailed with the PDF attached; replies go to your address",
      "One click sends a reminder when payment is late",
    ],
    visual: <InvoiceComposerMock />,
  },
  {
    title: "From enquiry to invoice",
    body: "Your booking site sends each enquiry to HermiteFlow. Follow it from new to completed, and turn it into an invoice when the price is agreed.",
    points: [
      "Six stages, from new to completed or cancelled",
      "The client record is created for you",
      "Your site can ask for the invoice to be raised and emailed at once",
    ],
    visual: <BookingToInvoiceMock />,
  },
  {
    title: "Know who owes you",
    body: "The dashboard shows what you've been paid, what's outstanding and what's late. Sent invoices turn overdue by themselves after the due date.",
    points: [
      "Draft, sent, overdue and paid at a glance",
      "Every invoice listed on the client it belongs to",
    ],
    visual: <ProductDashboardMock />,
  },
];

export default function Features() {
  return (
    <>
      <section className="pt-16 pb-16 sm:pt-24">
        <Container>
          <h1 className="mkt-display max-w-[15ch] text-[clamp(36px,6vw,60px)] text-[var(--mkt-ink)]">
            Everything between the job and the money
          </h1>
        </Container>
      </section>

      {sections.map(s => (
        <section
          key={s.title}
          className="border-t border-[var(--mkt-hairline)] py-16 sm:py-24"
        >
          <Container className="grid items-start gap-10 lg:grid-cols-[1fr_1.35fr] lg:gap-16">
            <div className="lg:sticky lg:top-24">
              <h2 className="mkt-display text-[clamp(26px,3.6vw,40px)] text-[var(--mkt-ink)]">
                {s.title}
              </h2>
              <p className="mt-4 text-[17px] leading-relaxed text-[var(--mkt-ink-subtle)]">
                {s.body}
              </p>
              <ul className="mt-7 divide-y divide-[var(--mkt-hairline)] border-y border-[var(--mkt-hairline)]">
                {s.points.map(p => (
                  <li
                    key={p}
                    className="py-3 text-[15px] text-[var(--mkt-ink-muted)]"
                  >
                    {p}
                  </li>
                ))}
              </ul>
            </div>
            <div className="min-w-0">{s.visual}</div>
          </Container>
        </section>
      ))}

      <section className="border-t border-[var(--mkt-hairline)] py-16 sm:py-24">
        <Container className="grid gap-10 md:grid-cols-2 md:gap-16">
          <div>
            <h2 className="text-[22px] font-medium text-[var(--mkt-ink)]">
              An API for your own site
            </h2>
            <p className="mt-3 text-[16px] leading-relaxed text-[var(--mkt-ink-subtle)]">
              Create a key that can only send bookings, or one that can do
              everything. Clients, invoices and bookings are all available over
              REST.
            </p>
            <MButton variant="secondary" className="mt-6" href="/docs#api">
              Read the API docs
            </MButton>
          </div>
          <div>
            <h2 className="text-[22px] font-medium text-[var(--mkt-ink)]">
              Kept separate and private
            </h2>
            <p className="mt-3 text-[16px] leading-relaxed text-[var(--mkt-ink-subtle)]">
              Each workspace sees only its own data. Sign-in is handled by
              Clerk, so HermiteFlow never sees your password, and API keys are
              stored only as a hash.
            </p>
            <MButton variant="secondary" className="mt-6" href="/privacy">
              Read the privacy policy
            </MButton>
          </div>
        </Container>
      </section>

      <section className="border-t border-[var(--mkt-hairline)] py-20 pb-28">
        <Container className="flex flex-col items-start gap-7 md:flex-row md:items-center md:justify-between">
          <h2 className="mkt-display max-w-[20ch] text-[clamp(26px,4vw,40px)] text-[var(--mkt-ink)]">
            Try it with your next job
          </h2>
          <div className="flex flex-wrap gap-3">
            <MButton size="lg" href={getSignupUrl()}>
              Create free account
            </MButton>
            <MButton variant="secondary" size="lg" href="/pricing">
              See pricing
            </MButton>
          </div>
        </Container>
      </section>
    </>
  );
}
