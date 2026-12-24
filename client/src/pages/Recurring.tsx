import { useLocation } from "wouter";
import { Repeat, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { FREQUENCY_LABEL } from "@/components/InvoiceDialogs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { money, shortDate } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export default function RecurringPage() {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const { data, error } = trpc.recurring.list.useQuery();
  const done = {
    onSuccess: () => utils.recurring.invalidate(),
    onError: (err: { message: string }) => toast.error(err.message),
  };
  const update = trpc.recurring.update.useMutation(done);
  const remove = trpc.recurring.delete.useMutation(done);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          Repeating invoices
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Retainers and regular work, invoiced for you each morning they&apos;re
          due
        </p>
      </div>
      {error ? (
        <p role="alert" className="py-12 text-center text-muted-foreground">
          We couldn&apos;t load these. Refresh the page to try again.
        </p>
      ) : !data ? (
        <Skeleton className="h-48 w-full" />
      ) : data.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            <Repeat className="mx-auto mb-3 h-8 w-8 opacity-40" />
            <p>
              Open any invoice, then choose <strong>Repeat this invoice</strong>{" "}
              from its menu.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => setLocation("/invoices")}
            >
              Go to invoices
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="divide-y p-0">
            {data.map(r => (
              <div
                key={r.id}
                className="grid gap-4 p-5 sm:grid-cols-[1fr_auto] sm:items-center"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {r.clientName}
                    <span className="ml-3 tabular-nums">
                      {money(r.total, r.currency)}
                    </span>
                  </p>
                  <p className="truncate text-sm text-muted-foreground">
                    {r.summary}
                  </p>
                  <p className="mt-1 text-sm">
                    {FREQUENCY_LABEL[r.frequency]}
                    {r.active
                      ? `, next on ${shortDate(r.nextRunDate)}`
                      : ", paused"}
                    {r.endDate && `, until ${shortDate(r.endDate)}`}
                  </p>
                  {r.lastError && (
                    <p className="mt-2 border-l-2 border-destructive pl-3 text-sm">
                      {r.lastError}
                    </p>
                  )}
                  {r.lastInvoiceId && (
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0"
                      onClick={() =>
                        setLocation(`/invoices/${r.lastInvoiceId}`)
                      }
                    >
                      See the last one
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
                  <label className="flex items-center gap-2">
                    <Switch
                      checked={r.autoSend}
                      onCheckedChange={autoSend =>
                        update.mutate({ id: r.id, autoSend })
                      }
                    />
                    Email it
                  </label>
                  <label className="flex items-center gap-2">
                    <Switch
                      checked={r.active}
                      onCheckedChange={active =>
                        update.mutate({ id: r.id, active })
                      }
                    />
                    On
                  </label>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Stop repeating for ${r.clientName}`}
                    onClick={() =>
                      confirm(
                        "Stop repeating this? Invoices already created stay."
                      ) && remove.mutate({ id: r.id })
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
