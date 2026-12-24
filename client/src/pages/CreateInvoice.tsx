import { trpc } from "@/lib/trpc";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { ArrowLeft } from "lucide-react";
import {
  LineItemsEditor,
  emptyLine,
  type LineItemForm,
} from "@/components/LineItemsEditor";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
  }).format(value);
}

export default function CreateInvoicePage() {
  const [, setLocation] = useLocation();
  const { data: clientsData } = trpc.clients.list.useQuery({
    limit: 100,
    offset: 0,
  });

  const [clientId, setClientId] = useState<string>("");
  const [issueDate, setIssueDate] = useState(
    new Date().toISOString().split("T")[0]
  );
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().split("T")[0];
  });
  const { data: settings } = trpc.organization.settings.useQuery();
  // Null until the person changes it: the workspace's usual rate applies.
  const [chosenVatRate, setVatRate] = useState<number | null>(null);
  const vatRate = chosenVatRate ?? settings?.defaultVatRate ?? 20;
  const [notes, setNotes] = useState("");
  // A client's own payment terms set the due date.
  const terms = clientsData?.items.find(c => c.id === clientId)?.paymentTerms;
  useEffect(() => {
    if (!terms || !issueDate) return;
    const due = new Date(issueDate);
    due.setUTCDate(due.getUTCDate() + terms);
    setDueDate(due.toISOString().slice(0, 10));
  }, [terms, issueDate]);
  const [lineItems, setLineItems] = useState<LineItemForm[]>([emptyLine()]);

  const subtotal = useMemo(
    () =>
      lineItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0),
    [lineItems]
  );
  const vatAmount = useMemo(
    () => Number(((subtotal * vatRate) / 100).toFixed(2)),
    [subtotal, vatRate]
  );
  const total = useMemo(
    () => Number((subtotal + vatAmount).toFixed(2)),
    [subtotal, vatAmount]
  );

  const createInvoice = trpc.invoice.create.useMutation({
    onSuccess: data => {
      toast.success("Invoice created");
      setLocation(`/invoices/${data?.id}`);
    },
    onError: err => toast.error(err.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId) {
      toast.error("Please select a client");
      return;
    }

    const validItems = lineItems.filter(item => item.description.trim());
    if (validItems.length === 0) {
      toast.error("Add at least one line item");
      return;
    }

    createInvoice.mutate({
      clientId,
      issueDate: new Date(issueDate).getTime(),
      dueDate: new Date(dueDate).getTime(),
      vatRate: chosenVatRate ?? undefined,
      notes: notes || undefined,
      lineItems: validItems.map((item, idx) => ({
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        sortOrder: idx,
      })),
    });
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back to invoices"
          onClick={() => setLocation("/invoices")}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">New invoice</h1>
          <p className="text-muted-foreground text-sm mt-1">
            It stays a draft until you send it
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        aria-label="Create invoice"
        className="space-y-6"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Invoice Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="invoice-client">Client</Label>
                <Select value={clientId} onValueChange={setClientId}>
                  <SelectTrigger id="invoice-client" aria-label="Client">
                    <SelectValue placeholder="Select a client" />
                  </SelectTrigger>
                  <SelectContent>
                    {clientsData?.items.length === 0 && (
                      <p className="px-2 py-1.5 text-sm text-muted-foreground">
                        No clients yet
                      </p>
                    )}
                    {clientsData?.items.map(c => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        {c.name} {c.company ? `(${c.company})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <button
                  type="button"
                  className="text-xs text-primary underline underline-offset-4"
                  onClick={() => setLocation("/clients/new")}
                >
                  Add a new client
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="issue-date">Issue Date</Label>
                  <Input
                    id="issue-date"
                    type="date"
                    required
                    value={issueDate}
                    onChange={e => setIssueDate(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="due-date">Due Date</Label>
                  <Input
                    id="due-date"
                    type="date"
                    required
                    value={dueDate}
                    onChange={e => setDueDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="vat-rate">VAT Rate (%)</Label>
                <Input
                  id="vat-rate"
                  type="number"
                  value={vatRate}
                  onChange={e => setVatRate(Number(e.target.value))}
                  min={0}
                  max={100}
                  step="0.01"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="invoice-notes">Notes</Label>
                <Textarea
                  id="invoice-notes"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="Additional notes..."
                  rows={3}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Summary</CardTitle>
            </CardHeader>
            <CardContent
              className="space-y-3"
              aria-live="polite"
              aria-atomic="true"
            >
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="font-mono">{formatCurrency(subtotal)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">VAT ({vatRate}%)</span>
                <span className="font-mono">{formatCurrency(vatAmount)}</span>
              </div>
              <Separator />
              <div className="flex justify-between text-lg font-bold">
                <span>Total</span>
                <span className="font-mono">{formatCurrency(total)}</span>
              </div>
            </CardContent>
          </Card>
        </div>

        <LineItemsEditor items={lineItems} onChange={setLineItems} />

        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => setLocation("/invoices")}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={createInvoice.isPending}
            aria-busy={createInvoice.isPending}
          >
            {createInvoice.isPending ? "Creating…" : "Create invoice"}
          </Button>
        </div>
      </form>
      <div role="status" aria-live="polite" className="sr-only">
        {createInvoice.isPending ? "Creating invoice" : ""}
      </div>
    </div>
  );
}
