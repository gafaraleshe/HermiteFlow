import type { ReactNode } from "react";
import { getSignupUrl } from "@/const";
import { Container, MButton } from "@/marketing/primitives";
import { InvoiceDocument } from "@/components/InvoiceDocument";
import { MonthlyChart } from "@/components/MonthlyChart";
import { BookingToInvoiceMock, Panel } from "@/marketing/mockups";

const SAMPLE_MONTHS = [
  1800, 2400, 1250, 3100, 2750, 4200, 5100, 4650, 3900, 2600, 3300, 4180,
].map((amount, i) => ({
  month: `2026-${String(i + 1).padStart(2, "0")}`,
  amount,
}));

const sections: {
  title: string;
  body: string;
  points: string[];
  visual: ReactNode;
}[] = [
  {
    title: "Invoices that add up",
    body: "See the finished invoice while you write it. Discounts, mixed VAT rates and part payments are worked out to the penny.",
    points: [
      "Your logo, numbering, currency and usual notes filled in",
      "Things you've billed before suggested as you type",
      "Duplicate any invoice, or repeat it weekly, monthly, quarterly or yearly",
      "PDF attached to the email, with replies going to your address",
    ],
    visual: (
      <InvoiceDocument
        seller={{
          name: "North Light Studio",
          address: "12 Example Street\nLondon",
          vatNumber: "GB 000 0000 00",
          paymentDetails: "Sort code 00-00-00, account 00000000",
        }}
        invoice={{
          number: "INV-2026-042",
          status: "sent",
          currency: "GBP",
          issueDate: "2026-06-01",
          dueDate: "2026-06-15",
          reference: "PO 1187",
          taxRate: 20,
          discountType: "percent",
          discountValue: 10,
          amountPaid: 900,
          clientName: "Harbour Press",
          lineItems: [
            { description: "Book launch film", quantity: 1, unitPrice: 2400 },
            { description: "Portraits", quantity: 6, unitPrice: 95 },
            {
              description: "Printed photo book",
              quantity: 20,
              unitPrice: 18,
              taxRate: 0,
            },
          ],
        }}
      />
    ),
  },
  {
    title: "Paid sooner",
    body: "Clients get a page of their own for each invoice, with no account to make. You see when they open it.",
    points: [
      "Automatic reminders before and after the due date, on the days you pick",
      "Deposits and part payments, with the balance kept up to date",
      "A Pay now button for your own Stripe, PayPal or bank payment page",
      "An activity log on every invoice: sent, opened, reminded, paid",
    ],
    visual: (
      <Panel>
        <ol className="space-y-5">
          {[
            ["Paid in full", "18 June, bank transfer"],
            ["Reminder sent", "18 June, automatic"],
            ["Deposit recorded", "4 June, £900.00"],
            ["Client opened the online invoice", "1 June, 11:40"],
            ["Emailed", "1 June, 09:12"],
          ].map(([what, when], i) => (
            <li key={what} className="flex gap-4">
              <span
                className="mt-2 h-2 w-2 shrink-0 rounded-full"
                style={{
                  background:
                    i === 0 ? "var(--accent)" : "var(--mkt-hairline-strong)",
                }}
              />
              <span className="text-[16px] text-[var(--mkt-ink)]">
                {what}
                <span className="block text-[14px] text-[var(--mkt-ink-subtle)]">
                  {when}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </Panel>
    ),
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
    body: "The dashboard shows what has come in, what's still owed and how late it is.",
    points: [
      "Money received, month by month",
      "What's owed, split by how late it is",
      "How long clients usually take to pay you",
      "Everything exports to a spreadsheet for your accountant",
    ],
    visual: (
      <Panel>
        <p className="mb-8 text-[15px] text-[var(--mkt-ink)]">
          Money received{" "}
          <span className="text-[var(--mkt-ink-subtle)]">(sample figures)</span>
        </p>
        <MonthlyChart data={SAMPLE_MONTHS} currency="GBP" />
      </Panel>
    ),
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
