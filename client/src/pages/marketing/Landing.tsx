import { getSignupUrl } from "@/const";
import { LiveInvoice } from "@/marketing/LiveInvoice";
import { Container, MButton } from "@/marketing/primitives";
import {
  FREE_CLIENT_LIMIT,
  FREE_INVOICES_PER_MONTH,
  PRO_PRICE,
} from "@shared/plans";

/** What HermiteFlow does between sending an invoice and being paid. */
const journey = [
  {
    when: "Monday, 09:12",
    title: "You send it",
    body: "Your client gets the PDF, a page to view it on, and how to pay you.",
  },
  {
    when: "Monday, 11:40",
    title: "They open it",
    body: "You can see that they have, so there's no wondering whether it arrived.",
  },
  {
    when: "Thursday",
    title: "The deposit lands",
    body: "Record part of the total. The balance is worked out everywhere it's shown.",
  },
  {
    when: "Three days late",
    title: "A reminder goes out",
    body: "On the days you choose, worded politely, without you writing it.",
  },
  {
    when: "The next morning",
    title: "Paid",
    body: "Reminders stop, and the money shows up in this month's figures.",
  },
];

const abilities: [string, string][] = [
  ["Discounts", "A percentage or a fixed amount, taken off before VAT."],
  ["Mixed VAT", "Different rates on different lines, broken down properly."],
  ["Repeating invoices", "Weekly to yearly, sent for you or left as drafts."],
  ["Your brand", "Your logo, your numbering and your own notes."],
  ["Fifteen currencies", "Bill abroad without mixing up your totals."],
  ["Pay now button", "Add your Stripe, PayPal or bank payment page."],
  ["Bookings", "Enquiries from your website become invoices in one step."],
  ["Accountant's export", "Every invoice and payment in one spreadsheet."],
];

export default function Landing() {
  return (
    <>
      <section className="mkt-hero relative">
        <Container className="grid gap-12 pb-20 pt-12 sm:pt-16 lg:grid-cols-[1fr_minmax(0,540px)] lg:gap-16 lg:pb-28 lg:pt-20">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <h1 className="mkt-display max-w-[12ch] text-[clamp(40px,6.4vw,72px)] text-[var(--mkt-ink)]">
              Turn the booking into a{" "}
              <em className="not-italic text-[var(--accent)]">paid invoice</em>
            </h1>
            <p className="mt-6 max-w-[44ch] text-[18px] leading-relaxed text-[var(--mkt-ink-subtle)]">
              Invoicing for photographers, filmmakers and small studios. It adds
              up the VAT, chases late payers and tells you who still owes you.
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
          </div>
          <div className="min-w-0">
            <h2 className="mb-4 text-[17px] font-medium text-[var(--mkt-ink)]">
              Go on, write one
            </h2>
            <LiveInvoice />
          </div>
        </Container>
      </section>

      <section className="border-t border-[var(--mkt-hairline)] py-20 sm:py-28">
        <Container className="grid gap-12 lg:grid-cols-[1fr_1.3fr] lg:gap-20">
          <h2 className="mkt-display max-w-[12ch] text-[clamp(30px,4.4vw,50px)] text-[var(--mkt-ink)] lg:sticky lg:top-28 lg:self-start">
            Then it does the waiting for you
          </h2>
          <ol className="mkt-journey relative">
            {journey.map(j => (
              <li key={j.title} className="relative pb-12 pl-10 last:pb-0">
                <span className="mkt-journey-dot" aria-hidden="true" />
                <p className="text-[13px] text-[var(--mkt-ink-subtle)]">
                  {j.when}
                </p>
                <h3 className="mt-1 text-[22px] font-medium text-[var(--mkt-ink)]">
                  {j.title}
                </h3>
                <p className="mt-2 max-w-[46ch] text-[16px] leading-relaxed text-[var(--mkt-ink-subtle)]">
                  {j.body}
                </p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      <section className="border-t border-[var(--mkt-hairline)] py-20 sm:py-28">
        <Container>
          <h2 className="mkt-display max-w-[18ch] text-[clamp(30px,4.4vw,50px)] text-[var(--mkt-ink)]">
            The parts you&apos;d miss
          </h2>
          <dl className="mt-12 grid border-t border-[var(--mkt-hairline)] sm:grid-cols-2 sm:gap-x-16">
            {abilities.map(([name, what]) => (
              <div
                key={name}
                className="grid gap-1 border-b border-[var(--mkt-hairline)] py-5 md:grid-cols-[170px_1fr] md:gap-4"
              >
                <dt className="text-[16px] font-medium text-[var(--mkt-ink)]">
                  {name}
                </dt>
                <dd className="text-[15px] leading-relaxed text-[var(--mkt-ink-subtle)]">
                  {what}
                </dd>
              </div>
            ))}
          </dl>
          <MButton variant="secondary" className="mt-10" href="/features">
            See every feature
          </MButton>
        </Container>
      </section>

      <section className="border-t border-[var(--mkt-hairline)] py-20 pb-28">
        <Container className="flex flex-col items-start gap-8 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="mkt-display max-w-[18ch] text-[clamp(30px,4.4vw,50px)] text-[var(--mkt-ink)]">
              Free until you&apos;re busy, then £{PRO_PRICE.monthly} a month
            </h2>
            <p className="mt-4 max-w-[50ch] text-[17px] text-[var(--mkt-ink-subtle)]">
              Every feature is on both plans. We never take a cut of what
              you&apos;re paid.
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
