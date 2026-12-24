import type { ReactNode } from "react";
import { CONTACT_EMAIL } from "@shared/contact";
import { Container } from "@/marketing/primitives";

const mail = (
  <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-4">
    {CONTACT_EMAIL}
  </a>
);

const privacy: [string, ReactNode][] = [
  [
    "Who we are",
    <>
      HermiteFlow is made by Hermite Labs. For anything about your data, email{" "}
      {mail}.
    </>,
  ],
  [
    "What we keep",
    "Your name, email address and sign-in details; your business details; and the clients, invoices and bookings you add. If you use the contact form, we receive what you write in it.",
  ],
  [
    "Your clients' details",
    "Records about your own clients belong to you. We store and send them only to run the service for you, for example to email an invoice you asked us to send.",
  ],
  [
    "Who helps us run it",
    "Clerk (sign-in), Supabase (database), Vercel (hosting), Resend (email) and, if you subscribe, Polar (payments). Each receives only what it needs. We don't sell data or show adverts.",
  ],
  [
    "How long we keep it",
    "For as long as your account is open. Ask us to close it and we'll delete your workspace, except for anything the law requires us to keep.",
  ],
  [
    "Your rights",
    <>
      You can ask for a copy of your data, a correction or deletion by emailing{" "}
      {mail}. In the UK you can also complain to the Information
      Commissioner&apos;s Office.
    </>,
  ],
];

const terms: [string, ReactNode][] = [
  [
    "Using HermiteFlow",
    "You need an account, and you're responsible for keeping it secure. Use it for your own lawful business invoicing. Don't use it to send spam, or invoices for work that wasn't done.",
  ],
  [
    "Your invoices",
    "You're responsible for what your invoices say, including the VAT rate, and for your own tax records. HermiteFlow does the arithmetic; it doesn't give tax advice.",
  ],
  [
    "Plans and payment",
    "The free plan has the limits shown on the pricing page. Pro is billed in advance, monthly or yearly, through Polar, and renews until you cancel. After you cancel, you keep Pro until the end of the paid period.",
  ],
  [
    "Availability",
    "We work to keep HermiteFlow running, but can't promise it will never be interrupted. Download PDFs of anything you must keep.",
  ],
  [
    "Closing an account",
    <>
      You can stop at any time; email {mail} to close your account. We may
      suspend accounts that break these terms.
    </>,
  ],
  [
    "The law",
    "These terms are governed by the law of England and Wales. Nothing in them removes rights you have as a consumer.",
  ],
];

export default function Legal({ page }: { page: "privacy" | "terms" }) {
  return (
    <Container className="pt-16 pb-28 sm:pt-24">
      <h1 className="mkt-display text-[clamp(36px,6vw,56px)] text-[var(--mkt-ink)]">
        {page === "privacy" ? "Privacy policy" : "Terms of service"}
      </h1>
      <p className="mt-4 text-[14px] text-[var(--mkt-ink-subtle)]">
        Last updated 24 December 2026
      </p>
      <dl className="mt-12 max-w-[900px] divide-y divide-[var(--mkt-hairline)] border-t border-[var(--mkt-hairline)]">
        {(page === "privacy" ? privacy : terms).map(([title, body]) => (
          <div key={title} className="grid gap-2 py-7 md:grid-cols-[1fr_2fr]">
            <dt className="text-[16px] font-medium text-[var(--mkt-ink)]">
              {title}
            </dt>
            <dd className="text-[16px] leading-relaxed text-[var(--mkt-ink-subtle)]">
              {body}
            </dd>
          </div>
        ))}
      </dl>
    </Container>
  );
}
