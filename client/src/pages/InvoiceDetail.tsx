import { useState } from "react";
import { useLocation, useParams } from "wouter";
import {
  ArrowLeft,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Mail,
  MoreHorizontal,
  Pencil,
  Repeat,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { InvoiceDocument } from "@/components/InvoiceDocument";
import {
  METHOD_LABEL,
  PaymentDialog,
  RepeatDialog,
  SendDialog,
} from "@/components/InvoiceDialogs";
import { InvoiceStatus } from "@/components/InvoiceStatus";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { downloadPdf } from "@/lib/download";
import { dueLabel, money, shortDate } from "@/lib/format";
import { trpc } from "@/lib/trpc";

const EVENT: Record<string, string> = {
  created: "Draft created",
  sent: "Emailed",
  marked_sent: "Marked as sent",
  viewed: "Client opened the online invoice",
  reminder: "Reminder",
  payment: "Payment recorded",
  payment_removed: "Payment removed",
  voided: "Voided",
};

const when = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export default function InvoiceDetailPage() {
  const id = useParams<{ id: string }>().id ?? "";
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [dialog, setDialog] = useState<"send" | "pay" | "repeat" | null>(null);

  const query = trpc.invoice.getById.useQuery({ id }, { enabled: !!id });
  const settings = trpc.organization.settings.useQuery();
  const events = trpc.invoice.events.useQuery({ id }, { enabled: !!id });

  const refresh = () => {
    utils.invoice.invalidate();
    utils.dashboard.invalidate();
  };
  const onError = (err: { message: string }) => toast.error(err.message);
  const pdf = trpc.invoice.generatePdf.useMutation({
    onSuccess: data => downloadPdf(data.filename, data.base64),
    onError,
  });
  const setStatus = trpc.invoice.updateStatus.useMutation({
    onSuccess: refresh,
    onError,
  });
  const removePayment = trpc.invoice.deletePayment.useMutation({
    onSuccess: () => {
      toast.success("Payment removed");
      refresh();
    },
    onError,
  });
  const duplicate = trpc.invoice.duplicate.useMutation({
    onSuccess: copy => {
      refresh();
      toast.success("Copied to a new draft");
      setLocation(`/invoices/${copy?.id}/edit`);
    },
    onError,
  });
  const remove = trpc.invoice.delete.useMutation({
    onSuccess: () => {
      refresh();
      toast.success("Draft deleted");
      setLocation("/invoices");
    },
    onError,
  });

  if (query.error)
    return (
      <div role="alert" className="py-12 text-center">
        <p className="text-muted-foreground">{query.error.message}</p>
        <Button
          variant="outline"
          className="mt-4"
          onClick={() => setLocation("/invoices")}
        >
          Back to invoices
        </Button>
      </div>
    );
  const invoice = query.data;
  if (!invoice || !settings.data)
    return <Skeleton className="h-[70vh] w-full" />;

  const open = invoice.status === "sent" || invoice.status === "overdue";
  const draft = invoice.status === "draft";
  const untouched = invoice.payments.length === 0;
  const paid = Number(invoice.amountPaid);
  const share = Number(invoice.total) ? paid / Number(invoice.total) : 0;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(invoice!.url);
      toast.success("Link copied");
    } catch {
      // Clipboard access can be refused; show the link so it can be copied.
      window.prompt("Copy this link", invoice!.url);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Back to invoices"
          onClick={() => setLocation("/invoices")}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-[180px] flex-1">
          <h1 className="font-mono text-2xl font-bold tracking-tight">
            {invoice.number}
          </h1>
          <p className="text-sm text-muted-foreground">
            <InvoiceStatus status={invoice.status} partPaid={paid > 0} />
            {open && <span> · {dueLabel(invoice.dueDate)}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {draft && (
            <Button
              variant="outline"
              onClick={() => setLocation(`/invoices/${id}/edit`)}
            >
              <Pencil className="mr-1.5 h-4 w-4" />
              Edit
            </Button>
          )}
          {invoice.status !== "void" && (
            <Button
              variant={draft ? "default" : "outline"}
              onClick={() => setDialog("send")}
            >
              <Mail className="mr-1.5 h-4 w-4" />
              {draft ? "Send" : open ? "Send again" : "Send a copy"}
            </Button>
          )}
          {open && (
            <Button onClick={() => setDialog("pay")}>Record payment</Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label="More actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem
                disabled={pdf.isPending}
                onClick={() => pdf.mutate({ id })}
              >
                <Download className="mr-2 h-4 w-4" />
                Download PDF
              </DropdownMenuItem>
              {!draft && (
                <DropdownMenuItem onClick={copyLink}>
                  <Link2 className="mr-2 h-4 w-4" />
                  Copy client&apos;s link
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                disabled={duplicate.isPending}
                onClick={() => duplicate.mutate({ id })}
              >
                <Copy className="mr-2 h-4 w-4" />
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setDialog("repeat")}>
                <Repeat className="mr-2 h-4 w-4" />
                Repeat this invoice
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {draft && (
                <DropdownMenuItem
                  onClick={() => setStatus.mutate({ id, status: "sent" })}
                >
                  Mark as sent
                </DropdownMenuItem>
              )}
              {open && untouched && (
                <DropdownMenuItem
                  onClick={() => setStatus.mutate({ id, status: "draft" })}
                >
                  Back to draft, to edit
                </DropdownMenuItem>
              )}
              {open && untouched && (
                <DropdownMenuItem
                  className="text-destructive"
                  onClick={() =>
                    confirm(
                      `Void ${invoice.number}? It stays on record but nobody owes it. This can't be undone.`
                    ) && setStatus.mutate({ id, status: "void" })
                  }
                >
                  <X className="mr-2 h-4 w-4" />
                  Void
                </DropdownMenuItem>
              )}
              {draft && (
                <DropdownMenuItem
                  className="text-destructive"
                  onClick={() =>
                    confirm(
                      `Delete draft ${invoice.number}? This can't be undone.`
                    ) && remove.mutate({ id })
                  }
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete draft
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 lg:max-w-[820px]">
          <InvoiceDocument seller={settings.data} invoice={invoice} />
        </div>

        <div className="space-y-4">
          {!draft && invoice.status !== "void" && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Payment</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-2xl font-bold tabular-nums">
                    {money(
                      open ? invoice.balance : invoice.total,
                      invoice.currency
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {open ? "still to pay" : "paid in full"}
                    {paid > 0 &&
                      open &&
                      `, ${money(paid, invoice.currency)} received`}
                  </p>
                </div>
                <div className="h-1.5 bg-muted" aria-hidden="true">
                  <div
                    className="h-full origin-left bg-primary transition-transform duration-700 ease-out"
                    style={{ transform: `scaleX(${share})` }}
                  />
                </div>
                {invoice.payments.length > 0 && (
                  <ul className="divide-y text-sm">
                    {invoice.payments.map(p => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <span className="min-w-0">
                          {shortDate(p.paidOn)}
                          <span className="block truncate text-xs text-muted-foreground">
                            {[p.method && METHOD_LABEL[p.method], p.reference]
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                        </span>
                        <span className="flex items-center gap-1 tabular-nums">
                          {money(p.amount, p.currency)}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground"
                            aria-label={`Remove payment of ${money(p.amount, p.currency)}`}
                            onClick={() =>
                              confirm("Remove this payment?") &&
                              removePayment.mutate({ id: p.id })
                            }
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          )}

          {!draft && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Client&apos;s page</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-muted-foreground">
                  {invoice.viewedAt
                    ? `First opened ${when.format(new Date(invoice.viewedAt))}. Seen ${invoice.viewCount} ${invoice.viewCount === 1 ? "time" : "times"}.`
                    : "Not opened yet."}
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={copyLink}>
                    <Link2 className="mr-1.5 h-4 w-4" />
                    Copy link
                  </Button>
                  <Button variant="ghost" size="sm" asChild>
                    <a
                      href={`/i/${invoice.publicToken}?preview`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink className="mr-1.5 h-4 w-4" />
                      Preview
                    </a>
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Activity</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-3 text-sm">
                {events.data?.map(e => (
                  <li key={e.id}>
                    {EVENT[e.type] ?? e.type}
                    <span className="block break-words text-xs text-muted-foreground">
                      {when.format(new Date(e.createdAt))}
                      {e.detail && `, ${e.detail}`}
                    </span>
                  </li>
                ))}
                {events.data?.length === 0 && (
                  <li className="text-muted-foreground">Nothing yet</li>
                )}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>

      {dialog === "send" && (
        <SendDialog invoice={invoice} onClose={() => setDialog(null)} />
      )}
      {dialog === "pay" && (
        <PaymentDialog invoice={invoice} onClose={() => setDialog(null)} />
      )}
      {dialog === "repeat" && (
        <RepeatDialog invoice={invoice} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
