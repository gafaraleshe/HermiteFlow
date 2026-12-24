import { useEffect } from "react";
import { useLocation } from "wouter";
import { ArrowRight, Check, Plus } from "lucide-react";
import { InvoiceStatus } from "@/components/InvoiceStatus";
import { MonthlyChart } from "@/components/MonthlyChart";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { dueLabel, money } from "@/lib/format";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

const AGING = [
  ["notDue", "Not due yet"],
  ["late30", "1 to 30 days late"],
  ["late60", "31 to 60 days late"],
  ["lateOver60", "Over 60 days late"],
] as const;

export default function Home() {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const { data: s, error } = trpc.dashboard.stats.useQuery();
  const { data: recent } = trpc.dashboard.recentInvoices.useQuery();
  const { data: settings } = trpc.organization.settings.useQuery();

  // Have the form's data ready, so "New invoice" opens at once.
  useEffect(() => {
    utils.clients.list.prefetch({ limit: 100, offset: 0 });
  }, [utils]);

  if (error)
    return (
      <p role="alert" className="py-12 text-center text-muted-foreground">
        We couldn&apos;t load your dashboard. Refresh the page to try again.
      </p>
    );
  if (!s)
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );

  const fmt = (v: number) => money(v, s.currency);
  const late = s.aging.late30 + s.aging.late60 + s.aging.lateOver60;
  const steps = [
    {
      done: Boolean(settings?.paymentDetails || settings?.paymentLinkUrl),
      label: "Say how clients should pay you",
      to: "/settings",
    },
    { done: s.clientCount > 0, label: "Add a client", to: "/clients/new" },
    {
      done: s.invoiceCount > s.draftCount,
      label: "Send your first invoice",
      to: s.draftCount ? "/invoices" : "/invoices/new",
    },
  ];
  const settingUp = settings && steps.some(step => !step.done);

  return (
    <div className="space-y-6 motion-safe:animate-[page-in_.35s_ease-out_both]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
        <Button onClick={() => setLocation("/invoices/new")}>
          <Plus className="mr-1.5 h-4 w-4" />
          New invoice
        </Button>
      </div>

      {settingUp && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Get set up</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="grid gap-2 md:grid-cols-3">
              {steps.map(step => (
                <li key={step.label}>
                  <button
                    type="button"
                    disabled={step.done}
                    onClick={() => setLocation(step.to)}
                    className="flex w-full items-center gap-3 rounded-md border px-4 py-3 text-left text-sm transition-colors enabled:hover:bg-muted/60 disabled:text-muted-foreground"
                  >
                    <span
                      className={cn(
                        "grid h-5 w-5 shrink-0 place-items-center rounded-full border",
                        step.done &&
                          "border-primary bg-primary text-primary-foreground"
                      )}
                    >
                      {step.done && <Check className="h-3 w-3" />}
                    </span>
                    {step.label}
                    {step.done && <span className="sr-only">, done</span>}
                  </button>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}

      <Card className="py-0">
        <dl className="grid grid-cols-2 lg:grid-cols-4 [&>div]:border-border [&>div]:p-5 max-lg:[&>div:nth-child(n+3)]:border-t [&>div:nth-child(even)]:border-l lg:[&>div:nth-child(3)]:border-l">
          <Figure label="Owed to you" value={fmt(s.outstanding)}>
            {s.otherCurrencies
              .map(c => `+ ${money(c.outstanding, c.currency)}`)
              .join(", ")}
          </Figure>
          <Figure label="Late" value={fmt(late)} alert={late > 0}>
            {s.overdueCount > 0 &&
              `${s.overdueCount} ${s.overdueCount === 1 ? "invoice" : "invoices"}`}
          </Figure>
          <Figure
            label="Received this month"
            value={fmt(s.monthly[s.monthly.length - 1].amount)}
          >
            {s.totalRevenue > 0 && `${fmt(s.totalRevenue)} in all`}
          </Figure>
          <Figure
            label="Usual time to pay"
            value={
              s.daysToPay === null
                ? "Not yet known"
                : `${s.daysToPay} ${s.daysToPay === 1 ? "day" : "days"}`
            }
          />
        </dl>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1.7fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Money received, last 12 months
            </CardTitle>
          </CardHeader>
          <CardContent>
            <MonthlyChart data={s.monthly} currency={s.currency} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">What you&apos;re owed</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-4">
              {AGING.map(([key, label]) => (
                <li key={key}>
                  <div className="flex justify-between gap-3 text-sm">
                    <span>{label}</span>
                    <span className="tabular-nums">{fmt(s.aging[key])}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 bg-muted" aria-hidden="true">
                    <div
                      className={cn(
                        "h-full origin-left transition-transform duration-700 ease-out",
                        key === "notDue" ? "bg-primary" : "bg-destructive"
                      )}
                      style={{
                        transform: `scaleX(${s.outstanding ? s.aging[key] / s.outstanding : 0})`,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Latest invoices</CardTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setLocation("/invoices")}
          >
            See all
            <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent>
          {recent?.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Your invoices will appear here.
            </p>
          ) : (
            <ul className="divide-y">
              {recent?.map(inv => (
                <li key={inv.id}>
                  <a
                    href={`/invoices/${inv.id}`}
                    onClick={e => {
                      if (e.metaKey || e.ctrlKey) return;
                      e.preventDefault();
                      setLocation(`/invoices/${inv.id}`);
                    }}
                    onPointerEnter={() =>
                      utils.invoice.getById.prefetch(
                        { id: inv.id },
                        { staleTime: 30_000 }
                      )
                    }
                    className="-mx-2 grid grid-cols-[1fr_auto] items-center gap-x-4 rounded-md px-2 py-3 transition-colors hover:bg-muted/50 sm:grid-cols-[1.4fr_1fr_1fr_auto]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {inv.clientName}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {inv.number}
                      </span>
                    </span>
                    <InvoiceStatus
                      status={inv.status}
                      partPaid={Number(inv.amountPaid) > 0}
                      className="max-sm:order-3"
                    />
                    <span className="text-xs text-muted-foreground max-sm:order-4 max-sm:text-right">
                      {inv.status === "sent" || inv.status === "overdue"
                        ? dueLabel(inv.dueDate)
                        : ""}
                    </span>
                    <span className="text-right font-mono text-sm font-semibold tabular-nums">
                      {money(inv.total, inv.currency)}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Figure({
  label,
  value,
  alert,
  children,
}: {
  label: string;
  value: string;
  alert?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-1.5 truncate text-xl font-bold tracking-tight tabular-nums sm:text-2xl",
          alert && "text-red-700 dark:text-red-400"
        )}
      >
        {value}
      </dd>
      {children && (
        <dd className="mt-1 text-xs text-muted-foreground">{children}</dd>
      )}
    </div>
  );
}
