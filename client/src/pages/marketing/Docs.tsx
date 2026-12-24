import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { Container } from "@/marketing/primitives";
import {
  Bot,
  CalendarCheck,
  Code2,
  CreditCard,
  FileText,
  Plug,
  Rocket,
  Users,
} from "lucide-react";
import {
  FREE_CLIENT_LIMIT,
  FREE_INVOICES_PER_MONTH,
  PRO_PRICE,
} from "@shared/plans";
import type { ReactNode } from "react";

/* ── doc primitives ─────────────────────────────────────────────────────── */

function Code({ children }: { children: ReactNode }) {
  return (
    <code className="rounded-[5px] border border-[var(--mkt-hairline)] bg-[var(--mkt-surface-2)] px-1.5 py-0.5 font-mono text-[13px] text-[var(--mkt-primary-soft)]">
      {children}
    </code>
  );
}

function Pre({ children }: { children: ReactNode }) {
  return (
    <pre className="my-4 overflow-x-auto rounded-xl border border-[var(--mkt-hairline)] bg-[var(--mkt-surface-0)] p-4 font-mono text-[12.5px] leading-relaxed text-[var(--mkt-ink-muted)]">
      {children}
    </pre>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div className="my-4 rounded-lg border-l-2 border-[var(--mkt-primary)] bg-[var(--mkt-primary)]/[0.06] py-3 pl-4 pr-4 text-[14px] leading-relaxed text-[var(--mkt-ink-muted)]">
      {children}
    </div>
  );
}

function P({ children }: { children: ReactNode }) {
  return (
    <p className="mb-4 text-[15px] leading-relaxed text-[var(--mkt-mock-ink)]">
      {children}
    </p>
  );
}

function H({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2
      id={id}
      className="mkt-display scroll-mt-24 text-[26px] text-[var(--mkt-ink)] [&:not(:first-child)]:mt-2"
    >
      {children}
    </h2>
  );
}

function H3({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 mt-7 text-[16px] font-semibold tracking-tight text-[var(--mkt-ink)]">
      {children}
    </h3>
  );
}

function Section({
  id,
  icon: Icon,
  title,
  children,
}: {
  id: string;
  icon: typeof Rocket;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="scroll-mt-24 border-b border-[var(--mkt-line-soft)] py-10 first:pt-0 last:border-0">
      <div className="mb-4 flex items-center gap-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--mkt-hairline)] bg-[var(--mkt-surface-2)] text-[var(--mkt-primary-hover)]">
          <Icon className="h-4 w-4" />
        </span>
        <H id={id}>{title}</H>
      </div>
      {children}
    </section>
  );
}

function FeatureList({ rows }: { rows: [string, string][] }) {
  return (
    <ul className="my-4 space-y-2.5">
      {rows.map(([term, desc]) => (
        <li
          key={term}
          className="text-[15px] leading-relaxed text-[var(--mkt-mock-ink)]"
        >
          <span className="font-medium text-[var(--mkt-ink)]">{term}</span>
          <span className="text-[var(--mkt-ink-subtle)]">: {desc}</span>
        </li>
      ))}
    </ul>
  );
}

const API = "https://flow.hermitelabs.com/api/v1";

const ENDPOINTS: [string, string][] = [
  ["GET /me", "The workspace this key belongs to"],
  ["GET /bookings", "List bookings, or POST to add one"],
  ["GET /bookings/{id}", "One booking, or PATCH to change its status"],
  ["POST /bookings/{id}/convert", "Turn a booking into an invoice"],
  ["GET /clients", "List clients, or POST to add one"],
  ["GET /clients/{id}", "One client. Also PATCH and DELETE"],
  ["GET /invoices", "List invoices, or POST to create one"],
  ["GET /invoices/{id}", "One invoice. Also PATCH and DELETE"],
  ["POST /invoices/{id}/send", "Email it to the client"],
  ["POST /invoices/{id}/payments", "Record money received"],
  ["POST /invoices/{id}/duplicate", "Copy it to a new draft"],
  ["GET /invoices/{id}/pdf", "Download the PDF"],
  ["GET /dashboard/stats", "Paid, outstanding and overdue totals"],
];

/* ── navigation model ───────────────────────────────────────────────────── */

const nav: { group: string; items: { id: string; label: string }[] }[] = [
  {
    group: "Using HermiteFlow",
    items: [
      { id: "quickstart", label: "Your first invoice" },
      { id: "invoices", label: "Invoices" },
      { id: "clients", label: "Clients" },
      { id: "bookings", label: "Bookings" },
      { id: "plans", label: "Plans" },
    ],
  },
  {
    group: "Developers",
    items: [
      { id: "connect", label: "Connect a booking site" },
      { id: "api", label: "API reference" },
      { id: "mcp", label: "AI assistants" },
    ],
  },
];

const allIds = nav.flatMap(g => g.items.map(i => i.id));

/* ── page ───────────────────────────────────────────────────────────────── */

export default function Docs() {
  const [active, setActive] = useState<string>(allIds[0]);
  const observer = useRef<IntersectionObserver | null>(null);

  // Honor deep links like /docs#api on first load (SPA routing skips this).
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash && allIds.includes(hash)) {
      requestAnimationFrame(() => {
        document.getElementById(hash)?.scrollIntoView({ block: "start" });
        setActive(hash);
      });
    }
  }, []);

  useEffect(() => {
    observer.current?.disconnect();
    const visible = new Map<string, number>();
    observer.current = new IntersectionObserver(
      entries => {
        for (const e of entries) {
          if (e.isIntersecting) visible.set(e.target.id, e.intersectionRatio);
          else visible.delete(e.target.id);
        }
        // pick the section nearest the top that's on screen
        let best: string | null = null;
        for (const id of allIds) {
          if (visible.has(id)) {
            best = id;
            break;
          }
        }
        if (best) setActive(best);
      },
      { rootMargin: "-96px 0px -65% 0px", threshold: [0, 1] }
    );
    allIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) observer.current!.observe(el);
    });
    return () => observer.current?.disconnect();
  }, []);

  return (
    <Container className="py-12 sm:py-16">
      <div className="mb-10 border-b border-[var(--mkt-hairline-soft)] pb-8">
        <h1 className="mkt-display text-[clamp(32px,5vw,48px)] text-[var(--mkt-ink)]">
          HermiteFlow docs
        </h1>
      </div>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* sidebar */}
        <aside className="lg:sticky lg:top-20 lg:h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto">
          <nav className="space-y-6">
            {nav.map(group => (
              <div key={group.group}>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--mkt-ink-tertiary)]">
                  {group.group}
                </div>
                <ul className="space-y-0.5 border-l border-[var(--mkt-hairline-soft)]">
                  {group.items.map(item => (
                    <li key={item.id}>
                      <a
                        href={`#${item.id}`}
                        className={cn(
                          "-ml-px block border-l py-1.5 pl-3 text-[14px] transition-colors",
                          active === item.id
                            ? "border-[var(--mkt-primary)] text-[var(--mkt-ink)]"
                            : "border-transparent text-[var(--mkt-ink-subtle)] hover:text-[var(--mkt-ink-muted)]"
                        )}
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        {/* content */}
        <article className="min-w-0 max-w-[760px]">
          <Section id="quickstart" icon={Rocket} title="Your first invoice">
            <ol className="my-4 list-decimal space-y-3 pl-5 text-[15px] leading-relaxed text-[var(--mkt-mock-ink)] marker:text-[var(--accent)]">
              <li>
                <Link href="/signup" className="underline underline-offset-4">
                  Create an account
                </Link>
                . Your workspace is made for you.
              </li>
              <li>
                Open <strong>Settings</strong> and add your business name,
                address, usual VAT rate and how clients should pay you. These
                appear on every invoice.
              </li>
              <li>
                Under <strong>Clients</strong>, add who you&apos;re billing.
              </li>
              <li>
                Under <strong>Invoices</strong>, choose{" "}
                <strong>New invoice</strong>, add what you did, and create it.
                It stays a draft until you send it.
              </li>
              <li>
                Open the invoice and choose <strong>Send</strong>. Your client
                gets an email with the PDF attached.
              </li>
            </ol>
          </Section>

          <Section id="invoices" icon={FileText} title="Invoices">
            <P>
              Invoices are numbered in order for your workspace, such as{" "}
              <Code>INV-2026-001</Code>. You can change the prefix in Settings.
            </P>
            <FeatureList
              rows={[
                ["Draft", "only you can see it. Edit it as much as you like."],
                ["Sent", "emailed to the client and waiting for payment."],
                [
                  "Overdue",
                  "still unpaid after its due date. This is checked once a day.",
                ],
                ["Paid", "the whole balance has been received."],
                ["Void", "cancelled. It stays on record and nobody owes it."],
              ]}
            />
            <H3>Getting paid</H3>
            <P>
              Choose <strong>Record payment</strong> when money arrives. Enter
              less than the balance for a deposit or part payment. A payment
              entered by mistake can be removed.
            </P>
            <P>
              Every sent invoice has its own page for the client, linked from
              the email. The invoice shows when they first opened it. Add a
              payment page in <strong>Settings</strong> and the client gets a{" "}
              <strong>Pay now</strong> button. HermiteFlow can&apos;t see that
              payment, so record it yourself.
            </P>
            <H3>Reminders</H3>
            <P>
              Switch on automatic reminders in <strong>Settings</strong> and
              pick the days, before or after the due date. They go out each
              morning and stop when the invoice is paid. You can switch them off
              for one invoice, or send one by hand with{" "}
              <strong>Send again</strong>.
            </P>
            <H3>Repeating invoices</H3>
            <P>
              Open an invoice and choose <strong>Repeat this invoice</strong>{" "}
              from its menu. New ones are created on the date you set, and
              either emailed or left as drafts. Pause them under{" "}
              <strong>Repeating</strong>.
            </P>
            <H3>Correcting a mistake</H3>
            <P>
              A sent invoice with no payments can go back to draft to be edited,
              or be voided. Only drafts can be deleted, because a used invoice
              number has to stay on record.
            </P>
          </Section>

          <Section id="clients" icon={Users} title="Clients">
            <P>
              A client has contact details, a billing address and payment terms.
              The terms set the due date on their new invoices, so a client on
              14 days gets a due date two weeks after the issue date.
            </P>
            <P>A client with invoices can&apos;t be deleted.</P>
          </Section>

          <Section id="bookings" icon={CalendarCheck} title="Bookings">
            <P>
              A booking is an enquiry on its way to becoming a job. Move it
              through new, contacted, quoted, confirmed and completed, or mark
              it cancelled.
            </P>
            <P>
              <strong>Convert to invoice</strong> creates the client if they are
              new, then the invoice, using the quoted amount before VAT. You can
              email it at the same time. A booking makes one invoice only.
            </P>
          </Section>

          <Section id="plans" icon={CreditCard} title="Plans">
            <P>
              Starter is free for {FREE_CLIENT_LIMIT} clients and{" "}
              {FREE_INVOICES_PER_MONTH} new invoices a month. Pro has no limits
              and costs £{PRO_PRICE.monthly} a month or £{PRO_PRICE.annual} a
              year. See{" "}
              <Link href="/pricing" className="underline underline-offset-4">
                pricing
              </Link>
              .
            </P>
          </Section>

          <Section id="connect" icon={Plug} title="Connect a booking site">
            <P>
              Create a key under <strong>Integrations</strong> with{" "}
              <strong>Bookings only</strong> access. Keep it on your server,
              never in the browser. When someone submits your form, post it:
            </P>
            <Pre>{`curl ${API}/bookings \\
  -H "Authorization: Bearer $HERMITE_FLOW_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "Rosie Hart",
    "email": "rosie@example.com",
    "service_type": "Wedding photography",
    "event_date": "2027-06-12",
    "amount": 2850
  }'`}</Pre>
            <P>
              Only <Code>name</Code> and <Code>email</Code> are required. Add{" "}
              <Code>{'"auto_send": true'}</Code> with an <Code>amount</Code> to
              raise the invoice and email it straight away.
            </P>
          </Section>

          <Section id="api" icon={Code2} title="API reference">
            <P>
              The base address is <Code>{API}</Code>. Send your key as{" "}
              <Code>Authorization: Bearer ifk_live_…</Code>. Requests and
              responses are JSON, except the PDF.
            </P>
            <div className="my-5 overflow-x-auto border border-[var(--mkt-hairline)]">
              <table className="w-full min-w-[520px] text-left text-[14px]">
                <caption className="sr-only">Endpoints</caption>
                <tbody className="divide-y divide-[var(--mkt-hairline)]">
                  {ENDPOINTS.map(([call, what]) => (
                    <tr key={call}>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[12.5px] text-[var(--mkt-ink)]">
                        {call}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--mkt-ink-subtle)]">
                        {what}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <H3>Creating an invoice</H3>
            <Pre>{`curl ${API}/invoices \\
  -H "Authorization: Bearer $HERMITE_FLOW_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "client_id": "<client id>",
    "due_date": "2027-07-01",
    "line_items": [
      { "description": "Wedding film", "quantity": 1, "unit_price": 2400 }
    ]
  }'`}</Pre>
            <P>
              Leave out <Code>tax_rate</Code> to use the VAT rate in your
              settings. You can also send <Code>currency</Code>,{" "}
              <Code>reference</Code>, <Code>discount_type</Code>,{" "}
              <Code>discount_value</Code>, and a <Code>tax_rate</Code> on any
              line.
            </P>
            <H3>Lists and errors</H3>
            <P>
              Lists take <Code>page</Code> and <Code>limit</Code> (up to 100).
              Errors look like{" "}
              <Code>{'{ "error": { "code", "message" } }'}</Code>.
            </P>
            <P>
              The full specification is at{" "}
              <a
                href="/api/v1/openapi.json"
                className="underline underline-offset-4"
              >
                /api/v1/openapi.json
              </a>
              .
            </P>
            <Note>
              A bookings-only key can&apos;t read clients or invoices. Give full
              access only to tools you run yourself.
            </Note>
          </Section>

          <Section id="mcp" icon={Bot} title="AI assistants">
            <P>
              An MCP server lets Claude and similar assistants work with your
              clients and invoices. It runs on your own computer with a
              full-access key.{" "}
              <a
                href="https://github.com/gafaraleshe/HermiteFlow/tree/main/mcp"
                className="underline underline-offset-4"
              >
                Setup instructions on GitHub
              </a>
              .
            </P>
          </Section>

          <p className="pt-10 text-[15px] text-[var(--mkt-ink-subtle)]">
            Can&apos;t find it?{" "}
            <Link
              href="/contact"
              className="text-[var(--mkt-ink)] underline underline-offset-4"
            >
              Ask us
            </Link>
            .
          </p>
        </article>
      </div>
    </Container>
  );
}
