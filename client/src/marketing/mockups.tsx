import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  FileText,
  Users,
  Settings,
  CalendarCheck,
  Plus,
  ArrowUpRight,
  Send,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { HermiteMark } from "@/brand/HermiteMark";
import { CountUp, EASE, Stagger, StaggerItem } from "./motion";
import type { ReactNode } from "react";

const gbp = (v: number) => `£${Math.round(v).toLocaleString("en-GB")}`;
const num = (v: number) => Math.round(v).toLocaleString("en-GB");

/**
 * Illustrations of the HermiteFlow app with sample data. Show only what the
 * product really does: no feature may appear here before it exists.
 */

/** App-window chrome wrapper with traffic-light dots + a fake URL bar. */
export function WindowFrame({
  children,
  className,
  url = "flow.hermitelabs.com",
}: {
  children: ReactNode;
  className?: string;
  url?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-[var(--mkt-hairline)] bg-[var(--mkt-surface-0)] shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]",
        "ring-1 ring-white/5",
        className
      )}
    >
      <div className="flex items-center gap-3 border-b border-[var(--mkt-hairline-soft)] bg-[var(--mkt-surface-1)] px-4 py-2.5">
        <div className="flex gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--mkt-mock-border)]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--mkt-mock-border)]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--mkt-mock-border)]" />
        </div>
        <div className="mx-auto flex h-6 w-full max-w-[280px] items-center justify-center gap-1.5 rounded-md bg-[var(--mkt-surface-0)] text-[11px] text-[var(--mkt-ink-tertiary)]">
          <span className="h-2.5 w-2.5 rounded-full border border-[var(--mkt-hairline-strong)]" />
          {url}
        </div>
        <div className="h-2.5 w-8" />
      </div>
      {children}
    </div>
  );
}

const sidebarNav = [
  { icon: LayoutDashboard, label: "Dashboard", active: true },
  { icon: FileText, label: "Invoices", active: false },
  { icon: Users, label: "Clients", active: false },
  { icon: CalendarCheck, label: "Bookings", active: false },
  { icon: Settings, label: "Settings", active: false },
];

const stats = [
  {
    label: "Total Revenue",
    n: 38410,
    fmt: gbp,
  },
  { label: "Outstanding", n: 4180, fmt: gbp },
  {
    label: "Invoices",
    n: 46,
    fmt: num,
  },
  { label: "Overdue", n: 1, fmt: num },
];

type Row = {
  number: string;
  client: string;
  total: string;
  status: "Paid" | "Sent" | "Overdue" | "Draft";
  due: string;
};

const rows: Row[] = [
  {
    number: "INV-2026-184",
    client: "Northwind Studio",
    total: "£4,200.00",
    status: "Paid",
    due: "12 Jun",
  },
  {
    number: "INV-2026-183",
    client: "Harbour Press",
    total: "£1,950.00",
    status: "Sent",
    due: "28 Jun",
  },
  {
    number: "INV-2026-182",
    client: "Bright & Co.",
    total: "£2,480.00",
    status: "Overdue",
    due: "04 Jun",
  },
  {
    number: "INV-2026-181",
    client: "Fern & Flint",
    total: "£3,120.00",
    status: "Paid",
    due: "09 Jun",
  },
  {
    number: "INV-2026-180",
    client: "Cobalt Design",
    total: "£1,340.00",
    status: "Draft",
    due: "—",
  },
];

const statusStyles: Record<
  Row["status"],
  { dot: string; text: string; bg: string }
> = {
  Paid: {
    dot: "var(--mkt-success)",
    text: "var(--mkt-success-ink)",
    bg: "rgba(39,166,68,0.12)",
  },
  Sent: {
    dot: "var(--mkt-primary)",
    text: "var(--mkt-primary-soft)",
    bg: "color-mix(in oklab, var(--accent) 14%, transparent)",
  },
  Overdue: { dot: "#c75d5d", text: "#f0a0a0", bg: "rgba(199,93,93,0.12)" },
  Draft: {
    dot: "var(--mkt-ink-tertiary)",
    text: "var(--mkt-mock-ink-2)",
    bg: "rgba(255,255,255,0.05)",
  },
};

const StatusBadge = ({ status }: { status: Row["status"] }) => {
  const s = statusStyles[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
      style={{ background: s.bg, color: s.text }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ background: s.dot }}
      />
      {status}
    </span>
  );
};

/**
 * The hero "screenshot": the full HermiteFlow dashboard.
 */
export function ProductDashboardMock({ className }: { className?: string }) {
  return (
    <WindowFrame className={className}>
      <div className="flex min-h-[460px] bg-[var(--mkt-surface-0)] text-left">
        {/* Sidebar */}
        <aside className="hidden w-[200px] shrink-0 flex-col border-r border-[var(--mkt-mock-1)] bg-[var(--mkt-surface-0)] p-3 sm:flex">
          <div className="flex items-center gap-2 px-2 py-2">
            <HermiteMark size={16} product="flow" title="" />
            <span className="text-[14px] font-semibold tracking-tight text-[var(--mkt-ink)]">
              HermiteFlow
            </span>
          </div>
          <nav className="mt-4 flex flex-col gap-0.5">
            {sidebarNav.map(item => (
              <div
                key={item.label}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px]",
                  item.active
                    ? "bg-[var(--mkt-primary)]/12 text-[var(--mkt-ink)]"
                    : "text-[var(--mkt-ink-subtle)]"
                )}
              >
                <item.icon
                  className="h-3.5 w-3.5"
                  style={{
                    color: item.active ? "var(--mkt-primary-hover)" : undefined,
                  }}
                />
                {item.label}
              </div>
            ))}
          </nav>
          <div className="mt-auto flex items-center gap-2 rounded-md px-2 py-2">
            <div className="h-7 w-7 rounded-full bg-gradient-to-br from-[var(--mkt-primary)] to-[var(--mkt-primary-hover)] text-center text-[12px] font-semibold leading-7 text-[var(--accent-ink)]">
              Y
            </div>
            <div className="min-w-0">
              <div className="truncate text-[12px] font-medium text-[var(--mkt-ink-muted)]">
                Your studio
              </div>
              <div className="truncate text-[10px] text-[var(--mkt-ink-tertiary)]">
                Owner
              </div>
            </div>
          </div>
        </aside>

        {/* Main */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Topbar */}
          <div className="flex items-center justify-between border-b border-[var(--mkt-mock-1)] px-4 py-3 sm:px-5">
            <div>
              <div className="text-[15px] font-semibold tracking-tight text-[var(--mkt-ink)]">
                Dashboard
              </div>
              <div className="text-[11px] text-[var(--mkt-ink-tertiary)]">
                What you've been paid, and what you're owed
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-md bg-[var(--mkt-primary)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--accent-ink)]">
                <Plus className="h-3 w-3" />
                New invoice
              </div>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 space-y-4 p-4 sm:p-5">
            {/* Stats */}
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              {stats.map(s => (
                <div
                  key={s.label}
                  className="rounded-lg border border-[var(--mkt-mock-2)] bg-[var(--mkt-surface-1)] p-3"
                >
                  <div className="text-[11px] text-[var(--mkt-ink-tertiary)]">
                    {s.label}
                  </div>
                  <CountUp
                    to={s.n}
                    format={s.fmt}
                    className="mt-1.5 block text-[18px] font-semibold tracking-tight text-[var(--mkt-ink)]"
                  />
                </div>
              ))}
            </div>

            {/* Recent invoices */}
            <div>
              <div className="rounded-lg border border-[var(--mkt-mock-2)] bg-[var(--mkt-surface-1)]">
                <div className="flex items-center justify-between border-b border-[var(--mkt-mock-1)] px-4 py-2.5">
                  <span className="text-[12px] font-medium text-[var(--mkt-ink-muted)]">
                    Recent invoices
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] text-[var(--mkt-primary-hover)]">
                    View all <ArrowUpRight className="h-2.5 w-2.5" />
                  </span>
                </div>
                <Stagger className="divide-y divide-[var(--mkt-line-soft)]">
                  {rows.map(r => (
                    <StaggerItem
                      key={r.number}
                      className="grid grid-cols-[auto_minmax(0,1fr)_auto_64px] items-center gap-2 px-4 py-2.5 text-[11px]"
                    >
                      <span className="whitespace-nowrap font-mono text-[var(--mkt-primary-soft)]">
                        {r.number}
                      </span>
                      <span className="truncate text-[var(--mkt-ink-muted)]">
                        {r.client}
                      </span>
                      <span className="text-right font-mono font-medium text-[var(--mkt-ink)]">
                        {r.total}
                      </span>
                      <span className="flex justify-end">
                        <StatusBadge status={r.status} />
                      </span>
                    </StaggerItem>
                  ))}
                </Stagger>
              </div>
            </div>
          </div>
        </div>
      </div>
    </WindowFrame>
  );
}

/** Secondary mock: an invoice being composed (used in feature sections). */
export function InvoiceComposerMock({ className }: { className?: string }) {
  const lines = [
    { desc: "Wedding film, full day", qty: "1", price: "£2,400.00" },
    { desc: "Second shooter", qty: "1", price: "£650.00" },
    { desc: "Extra edit, 5 minutes", qty: "1", price: "£350.00" },
  ];
  return (
    <WindowFrame className={className} url="flow.hermitelabs.com/invoices/new">
      <div className="grid min-h-[420px] grid-cols-1 bg-[var(--mkt-surface-0)] lg:grid-cols-[1.1fr_1fr]">
        {/* Form side */}
        <div className="border-b border-[var(--mkt-mock-1)] p-5 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold tracking-tight text-[var(--mkt-ink)]">
              New invoice
            </span>
            <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-medium text-[var(--mkt-mock-ink-2)]">
              Draft
            </span>
          </div>

          <div className="mt-4 space-y-3">
            <div>
              <div className="mb-1 text-[10px] uppercase tracking-wide text-[var(--mkt-ink-tertiary)]">
                Bill to
              </div>
              <div className="flex items-center justify-between rounded-md border border-[var(--mkt-hairline)] bg-[var(--mkt-surface-1)] px-3 py-2 text-[12px] text-[var(--mkt-ink-muted)]">
                Northwind Studio
                <span className="text-[var(--mkt-ink-tertiary)]">▾</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="mb-1 text-[10px] uppercase tracking-wide text-[var(--mkt-ink-tertiary)]">
                  Issue date
                </div>
                <div className="rounded-md border border-[var(--mkt-hairline)] bg-[var(--mkt-surface-1)] px-3 py-2 text-[12px] text-[var(--mkt-ink-muted)]">
                  23 Jun 2026
                </div>
              </div>
              <div>
                <div className="mb-1 text-[10px] uppercase tracking-wide text-[var(--mkt-ink-tertiary)]">
                  Due
                </div>
                <div className="rounded-md border border-[var(--mkt-hairline)] bg-[var(--mkt-surface-1)] px-3 py-2 text-[12px] text-[var(--mkt-ink-muted)]">
                  Net 30
                </div>
              </div>
            </div>

            <div className="rounded-md border border-[var(--mkt-hairline)] bg-[var(--mkt-surface-1)]">
              {lines.map((l, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between border-b border-[var(--mkt-line-soft)] px-3 py-2 text-[11px] last:border-0"
                >
                  <span className="truncate text-[var(--mkt-ink-muted)]">
                    {l.desc}
                  </span>
                  <span className="ml-3 shrink-0 font-mono text-[var(--mkt-ink)]">
                    {l.price}
                  </span>
                </div>
              ))}
              <div className="flex items-center gap-1.5 px-3 py-2 text-[11px] text-[var(--mkt-primary-hover)]">
                <Plus className="h-3 w-3" /> Add line item
              </div>
            </div>
          </div>
        </div>

        {/* Preview side */}
        <div className="bg-[var(--mkt-surface-0)] p-5">
          <div className="rounded-lg bg-white p-5 text-black shadow-[0_20px_60px_-30px_rgba(0,0,0,0.8)]">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[15px] font-bold tracking-tight">
                  Your Studio
                </div>
                <div className="mt-0.5 text-[10px] text-neutral-500">
                  12 Example Street, London
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wide text-neutral-400">
                  Invoice
                </div>
                <div className="font-mono text-[12px] font-semibold">
                  INV-2026-185
                </div>
              </div>
            </div>
            <div className="my-4 h-px bg-neutral-100" />
            <div className="space-y-1.5">
              {lines.map((l, i) => (
                <div
                  key={i}
                  className="flex justify-between text-[11px] text-neutral-700"
                >
                  <span className="truncate pr-3">{l.desc}</span>
                  <span className="font-mono">{l.price}</span>
                </div>
              ))}
            </div>
            <div className="my-3 h-px bg-neutral-100" />
            <div className="space-y-1 text-[11px]">
              <div className="flex justify-between text-neutral-500">
                <span>Subtotal</span>
                <span className="font-mono">£3,400.00</span>
              </div>
              <div className="flex justify-between text-neutral-500">
                <span>VAT (20%)</span>
                <span className="font-mono">£680.00</span>
              </div>
              <div className="flex justify-between pt-1 text-[13px] font-semibold text-black">
                <span>Total due</span>
                <span className="font-mono">£4,080.00</span>
              </div>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <div className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[var(--mkt-primary)] py-2 text-[11px] font-medium text-[var(--accent-ink)]">
              <Send className="h-3 w-3" /> Send invoice
            </div>
            <div className="flex items-center justify-center rounded-md border border-[var(--mkt-hairline)] bg-[var(--mkt-surface-1)] px-3 py-2 text-[11px] text-[var(--mkt-ink-muted)]">
              PDF
            </div>
          </div>
        </div>
      </div>
    </WindowFrame>
  );
}

/** An enquiry on its way to becoming an invoice. */
export function BookingToInvoiceMock({ className }: { className?: string }) {
  const stages = ["New", "Contacted", "Quoted", "Confirmed", "Completed"];
  return (
    <WindowFrame className={className} url="flow.hermitelabs.com/bookings">
      <div className="p-5 text-left sm:p-7">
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
                    i <= 3 ? "var(--accent)" : "var(--mkt-hairline-strong)",
                }}
              />
              <span
                className={cn(
                  "mt-2 block truncate text-[10px] sm:text-[12px]",
                  i === 3
                    ? "text-[var(--mkt-ink)]"
                    : "text-[var(--mkt-ink-subtle)]"
                )}
              >
                {stage}
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-7 border-t border-[var(--mkt-hairline)] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <span className="font-mono text-[var(--mkt-ink)]">
              INV-2026-185
            </span>
            <span className="text-[var(--mkt-ink-subtle)]">
              £2,850.00 + £570.00 VAT
            </span>
            <StatusBadge status="Sent" />
          </div>
        </div>
      </div>
    </WindowFrame>
  );
}
