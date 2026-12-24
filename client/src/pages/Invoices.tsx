import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Download, FileText, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { keepPreviousData } from "@tanstack/react-query";
import { InvoiceStatus } from "@/components/InvoiceStatus";
import { Pager, PAGE_SIZE } from "@/components/Pager";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { saveFile } from "@/lib/download";
import { dueLabel, localDay, money, shortDate } from "@/lib/format";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";

const FILTERS = ["all", "draft", "sent", "overdue", "paid", "void"] as const;
type Filter = (typeof FILTERS)[number];

/** Wait for a pause in typing before searching. */
function useSettled(value: string, ms = 200) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

export default function InvoicesPage() {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [status, setStatus] = useState<Filter>("all");
  const [typed, setTyped] = useState("");
  const search = useSettled(typed.trim());
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(0), [status, search]);
  const input = useMemo(
    () => ({
      status,
      search: search || undefined,
      limit: PAGE_SIZE,
      offset,
    }),
    [status, search, offset]
  );
  const { data, error, isPlaceholderData } = trpc.invoice.list.useQuery(input, {
    placeholderData: keepPreviousData,
  });
  const exportCsv = trpc.invoice.exportCsv.useMutation({
    onSuccess: ({ csv }) =>
      saveFile(
        `invoices-${localDay()}.csv`,
        // The mark makes Excel read £ and accents correctly.
        new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" })
      ),
    onError: err => toast.error(err.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Invoices</h1>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={exportCsv.isPending || !data?.total}
            onClick={() => exportCsv.mutate()}
          >
            <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Export
          </Button>
          <Button onClick={() => setLocation("/invoices/new")}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            New invoice
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative w-full max-w-xs">
          <label htmlFor="invoice-search" className="sr-only">
            Search invoices
          </label>
          <Search
            className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id="invoice-search"
            type="search"
            placeholder="Invoice number or client"
            value={typed}
            onChange={e => setTyped(e.target.value)}
            className="pl-9"
          />
        </div>
        <div
          className="flex flex-wrap gap-1"
          role="group"
          aria-label="Show invoices that are"
        >
          {FILTERS.map(f => (
            <Button
              key={f}
              size="sm"
              variant={status === f ? "secondary" : "ghost"}
              aria-pressed={status === f}
              onClick={() => setStatus(f)}
              className="h-9 capitalize"
            >
              {f}
            </Button>
          ))}
        </div>
      </div>

      <Card className="py-0">
        <CardContent className="p-0">
          {error ? (
            <p role="alert" className="py-12 text-center text-muted-foreground">
              We couldn&apos;t load your invoices. Refresh to try again.
            </p>
          ) : !data ? (
            <div className="space-y-3 p-6" aria-busy="true">
              {[1, 2, 3, 4, 5].map(i => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : data.items.length === 0 ? (
            <div className="py-14 text-center text-sm text-muted-foreground">
              <FileText
                className="mx-auto mb-3 h-8 w-8 opacity-40"
                aria-hidden="true"
              />
              {search || status !== "all"
                ? "No invoices match."
                : "Your invoices will appear here."}
            </div>
          ) : (
            <ul
              className={cn(
                "divide-y transition-opacity",
                isPlaceholderData && "opacity-60"
              )}
            >
              {data.items.map(inv => {
                const open = inv.status === "sent" || inv.status === "overdue";
                const part = Number(inv.amountPaid) > 0 && open;
                return (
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
                      className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 px-5 py-3.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 md:grid-cols-[1.5fr_1fr_1fr_auto]"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">
                          {inv.clientName ?? "Client"}
                          {inv.clientCompany && (
                            <span className="font-normal text-muted-foreground">
                              {" "}
                              {inv.clientCompany}
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {inv.number}
                        </span>
                      </span>
                      <span className="max-md:order-3">
                        <InvoiceStatus status={inv.status} partPaid={part} />
                        {open && inv.viewedAt && (
                          <span className="block text-xs text-muted-foreground">
                            Opened by client
                          </span>
                        )}
                      </span>
                      <span className="text-sm text-muted-foreground max-md:order-4 max-md:text-right max-md:text-xs">
                        {open
                          ? dueLabel(inv.dueDate)
                          : shortDate(inv.issueDate)}
                      </span>
                      <span className="text-right font-mono text-sm font-semibold tabular-nums">
                        {money(part ? inv.balance : inv.total, inv.currency)}
                        {part && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            of {money(inv.total, inv.currency)}
                          </span>
                        )}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
          <Pager
            offset={offset}
            total={data?.total ?? 0}
            onChange={setOffset}
          />
        </CardContent>
      </Card>
      <p className="sr-only" role="status">
        {data && `${data.total} invoices`}
      </p>
    </div>
  );
}
