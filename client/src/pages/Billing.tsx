import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PRO_PRICE, type BillingInterval } from "@shared/plans";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";

function Usage({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: number | null;
}) {
  return (
    <div>
      <div className="flex justify-between gap-4 text-sm">
        <span>{label}</span>
        <span className="font-mono text-muted-foreground">
          {limit === null ? `${used}, no limit` : `${used} of ${limit}`}
        </span>
      </div>
      {limit !== null && (
        <div className="mt-2 h-1.5 bg-muted" aria-hidden="true">
          <div
            className={
              used >= limit ? "h-full bg-destructive" : "h-full bg-primary"
            }
            style={{ width: `${Math.min(100, (used / limit) * 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}

const day = (d: Date | string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(d));

export default function BillingPage() {
  const [returned] = useState(() =>
    new URLSearchParams(window.location.search).has("upgraded")
  );
  // Polar confirms by webhook, usually seconds after sending the buyer back.
  // Keep checking for up to a minute.
  const [waiting, setWaiting] = useState(returned);
  const { data, error } = trpc.billing.status.useQuery(undefined, {
    refetchInterval: waiting ? 3000 : false,
  });
  useEffect(() => {
    if (!waiting) return;
    if (data?.plan === "pro") return setWaiting(false);
    const t = setTimeout(() => setWaiting(false), 60_000);
    return () => clearTimeout(t);
  }, [waiting, data?.plan]);

  const go = {
    onSuccess: ({ url }: { url: string }) => window.location.assign(url),
    onError: (err: { message: string }) => toast.error(err.message),
  };
  const checkout = trpc.billing.checkout.useMutation(go);
  const portal = trpc.billing.portal.useMutation(go);
  const busy = checkout.isPending || portal.isPending;
  const buy = (interval: BillingInterval) => checkout.mutate({ interval });

  if (error)
    return (
      <p role="alert" className="py-12 text-center text-muted-foreground">
        We couldn&apos;t load your plan. Refresh the page to try again.
      </p>
    );
  if (!data) return <Skeleton className="h-72 w-full max-w-2xl" />;

  const { plan, subscription: sub } = data;
  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Billing</h1>
      {returned && plan !== "pro" && (
        <p role="status" className="border-l-2 border-primary pl-3 text-sm">
          {waiting
            ? "Confirming your payment. This usually takes a few seconds."
            : "Your payment hasn't been confirmed yet. Refresh in a minute; if you've been charged and still see this, contact us."}
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {plan === "pro" ? "Pro" : "Starter"}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {!data.enabled
              ? "Pro isn't on sale yet, so there are no limits on your account."
              : plan === "starter"
                ? "The free plan."
                : sub?.status === "past_due"
                  ? "Your last payment failed. Update your card to keep Pro."
                  : sub?.currentPeriodEnd
                    ? sub.cancelAtPeriodEnd
                      ? `Cancelled. You have Pro until ${day(sub.currentPeriodEnd)}.`
                      : `Renews on ${day(sub.currentPeriodEnd)}.`
                    : "Unlimited clients and invoices."}
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          <Usage
            label="Clients"
            used={data.usage.clients}
            limit={data.limits.clients}
          />
          <Usage
            label="Invoices this month"
            used={data.usage.invoicesThisMonth}
            limit={data.limits.invoicesPerMonth}
          />
          {data.enabled && plan === "pro" && sub && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => portal.mutate()}
            >
              Manage subscription
            </Button>
          )}
        </CardContent>
      </Card>
      {data.enabled && plan === "starter" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Upgrade to Pro</CardTitle>
            <p className="text-sm text-muted-foreground">
              Unlimited clients and invoices. Cancel any time.
            </p>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button disabled={busy} onClick={() => buy("annual")}>
              £{PRO_PRICE.annual} a year
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => buy("monthly")}
            >
              £{PRO_PRICE.monthly} a month
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
