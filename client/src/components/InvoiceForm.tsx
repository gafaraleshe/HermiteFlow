import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { CURRENCIES } from "@shared/invoiceMath";
import type { AppRouter } from "../../../server/routers";
import type { inferRouterOutputs } from "@trpc/server";
import { InvoiceDocument } from "@/components/InvoiceDocument";
import {
  emptyLine,
  LineItemsEditor,
  toLineInput,
  type LineItemForm,
} from "@/components/LineItemsEditor";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { localDay } from "@/lib/format";
import { trpc } from "@/lib/trpc";

type Outputs = inferRouterOutputs<AppRouter>;
type Invoice = Outputs["invoice"]["getById"];
type Settings = Outputs["organization"]["settings"];
type Client = Outputs["clients"]["list"]["items"][number];

const selectClass =
  "border-input bg-background dark:bg-input/30 h-9 w-full rounded-md border px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

const addDays = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

/** Write or edit an invoice, with the finished document beside it. */
export function InvoiceForm({
  invoice,
  settings,
  clients,
}: {
  /** Editing this one; leave out to write a new one. */
  invoice?: Invoice;
  settings: Settings;
  clients: Client[];
}) {
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [clientId, setClientId] = useState(
    () =>
      invoice?.clientId ??
      new URLSearchParams(window.location.search).get("client") ??
      ""
  );
  const [addingClient, setAddingClient] = useState(clients.length === 0);
  const [newClient, setNewClient] = useState({ name: "", email: "" });
  const [issueDate, setIssueDate] = useState(invoice?.issueDate ?? localDay());
  // Null until typed: the client's payment terms decide it.
  const [chosenDue, setDueDate] = useState<string | null>(
    invoice?.dueDate ?? null
  );
  const client = clients.find(c => c.id === clientId);
  const dueDate =
    chosenDue ??
    (issueDate ? addDays(issueDate, client?.paymentTerms ?? 30) : "");
  const [currency, setCurrency] = useState<string>(
    invoice?.currency ?? settings.defaultCurrency
  );
  const [reference, setReference] = useState(invoice?.reference ?? "");
  const [vatRate, setVatRate] = useState(
    String(Number(invoice?.taxRate ?? settings.defaultVatRate))
  );
  const [discountType, setDiscountType] = useState<"" | "percent" | "amount">(
    invoice?.discountType ?? ""
  );
  const [discountValue, setDiscountValue] = useState(
    invoice?.discountType ? String(Number(invoice.discountValue)) : ""
  );
  const [notes, setNotes] = useState(
    invoice ? (invoice.notes ?? "") : (settings.defaultNotes ?? "")
  );
  const [reminders, setReminders] = useState(invoice?.remindersEnabled ?? true);
  const [items, setItems] = useState<LineItemForm[]>(
    () =>
      invoice?.lineItems.map(li => ({
        description: li.description,
        quantity: String(Number(li.quantity)),
        unitPrice: String(Number(li.unitPrice)),
        taxRate: li.taxRate == null ? "" : String(Number(li.taxRate)),
      })) ?? [emptyLine()]
  );
  const [perLineTax, setPerLineTax] = useState(
    invoice?.lineItems.some(li => li.taxRate != null) ?? false
  );

  const createClient = trpc.clients.create.useMutation();
  const create = trpc.invoice.create.useMutation();
  const update = trpc.invoice.update.useMutation();
  const [saving, setSaving] = useState(false);

  const lines = useMemo(
    () => items.map(l => toLineInput(perLineTax ? l : { ...l, taxRate: "" })),
    [items, perLineTax]
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const used = lines.filter(l => l.description);
    if (!used.length) return toast.error("Add at least one line to bill for");
    if (!addingClient && !clientId) return toast.error("Choose a client");
    if (dueDate < issueDate)
      return toast.error("The due date is before the issue date");
    setSaving(true);
    try {
      let billTo = clientId;
      if (addingClient) {
        const made = await createClient.mutateAsync({
          name: newClient.name.trim(),
          email: newClient.email.trim(),
        });
        // Keep it chosen, so a second try doesn't add the client twice.
        billTo = made.id;
        await utils.clients.list.invalidate();
        setClientId(made.id);
        setAddingClient(false);
      }
      const data = {
        clientId: billTo,
        issueDate: Date.parse(issueDate),
        dueDate: Date.parse(dueDate),
        currency: currency as (typeof CURRENCIES)[number],
        reference: reference.trim() || null,
        vatRate: Number(vatRate) || 0,
        discountType: discountType || null,
        discountValue: discountType ? Number(discountValue) || 0 : 0,
        remindersEnabled: reminders,
        notes: notes.trim() || null,
        lineItems: used.map((l, sortOrder) => ({ ...l, sortOrder })),
      };
      const saved = invoice
        ? await update.mutateAsync({ id: invoice.id, ...data })
        : await create.mutateAsync(data);
      utils.invoice.invalidate();
      utils.dashboard.invalidate();
      toast.success(invoice ? "Changes saved" : "Draft saved");
      setLocation(`/invoices/${saved?.id ?? invoice?.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "It wasn't saved");
    } finally {
      setSaving(false);
    }
  }

  const back = invoice ? `/invoices/${invoice.id}` : "/invoices";
  const number =
    invoice?.number ??
    `${settings.invoicePrefix}-${new Date().getFullYear()}-${String(settings.nextInvoiceSeq).padStart(3, "0")}`;

  return (
    <form
      onSubmit={submit}
      aria-label={invoice ? "Edit invoice" : "New invoice"}
      className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,540px)]"
    >
      <div className="min-w-0 space-y-6">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Back"
            onClick={() => setLocation(back)}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <h1 className="text-2xl font-bold tracking-tight">
            {invoice ? `Edit ${invoice.number}` : "New invoice"}
          </h1>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Client</CardTitle>
            {clients.length > 0 && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0"
                onClick={() => setAddingClient(v => !v)}
              >
                {addingClient
                  ? "Choose an existing client"
                  : "Add a new client"}
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {addingClient ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="client-name">Client name</Label>
                  <Input
                    id="client-name"
                    required
                    maxLength={255}
                    value={newClient.name}
                    onChange={e =>
                      setNewClient({ ...newClient, name: e.target.value })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="client-email">Client email</Label>
                  <Input
                    id="client-email"
                    type="email"
                    required
                    maxLength={320}
                    value={newClient.email}
                    onChange={e =>
                      setNewClient({ ...newClient, email: e.target.value })
                    }
                  />
                </div>
              </div>
            ) : (
              <select
                id="invoice-client"
                aria-label="Client"
                required
                className={selectClass}
                value={clientId}
                onChange={e => setClientId(e.target.value)}
              >
                <option value="" disabled>
                  Choose a client
                </option>
                {clients.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.company ? ` (${c.company})` : ""}
                  </option>
                ))}
              </select>
            )}
          </CardContent>
        </Card>

        <LineItemsEditor
          items={items}
          onChange={setItems}
          currency={currency}
          taxRate={Number(vatRate) || 0}
          perLineTax={perLineTax}
        />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">VAT and discount</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="vat-rate">VAT rate (%)</Label>
                <Input
                  id="vat-rate"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step="0.01"
                  required
                  value={vatRate}
                  onChange={e => setVatRate(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="discount-type">Discount</Label>
                <select
                  id="discount-type"
                  className={selectClass}
                  value={discountType}
                  onChange={e =>
                    setDiscountType(e.target.value as typeof discountType)
                  }
                >
                  <option value="">None</option>
                  <option value="percent">Percentage</option>
                  <option value="amount">Fixed amount</option>
                </select>
              </div>
              {discountType && (
                <div className="space-y-2">
                  <Label htmlFor="discount-value">
                    {discountType === "percent" ? "Percent off" : "Amount off"}
                  </Label>
                  <Input
                    id="discount-value"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={discountType === "percent" ? 100 : 100_000_000}
                    step="0.01"
                    required
                    value={discountValue}
                    onChange={e => setDiscountValue(e.target.value)}
                  />
                </div>
              )}
            </div>
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={perLineTax} onCheckedChange={setPerLineTax} />
              Some lines have a different VAT rate
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Dates and details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="issue-date">Issue date</Label>
                <Input
                  id="issue-date"
                  type="date"
                  required
                  value={issueDate}
                  onChange={e => setIssueDate(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="due-date">Due date</Label>
                <Input
                  id="due-date"
                  type="date"
                  required
                  value={dueDate}
                  onChange={e => setDueDate(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="currency">Currency</Label>
                <select
                  id="currency"
                  className={selectClass}
                  value={currency}
                  onChange={e => setCurrency(e.target.value)}
                >
                  {CURRENCIES.map(c => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="reference">Client&apos;s reference</Label>
                <Input
                  id="reference"
                  maxLength={120}
                  placeholder="PO number, if they gave you one"
                  value={reference}
                  onChange={e => setReference(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="invoice-notes">Notes for the client</Label>
              <Textarea
                id="invoice-notes"
                rows={3}
                maxLength={5000}
                value={notes}
                onChange={e => setNotes(e.target.value)}
              />
            </div>
            {settings.autoReminders && (
              <label className="flex items-center gap-3 text-sm">
                <Switch checked={reminders} onCheckedChange={setReminders} />
                Send automatic reminders for this invoice
              </label>
            )}
          </CardContent>
        </Card>

        <div className="sticky bottom-0 -mx-4 flex justify-end gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 xl:static xl:mx-0 xl:border-0 xl:bg-transparent xl:p-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => setLocation(back)}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : invoice ? "Save changes" : "Save draft"}
          </Button>
        </div>
      </div>

      <div className="min-w-0 xl:sticky xl:top-6">
        <h2 className="mb-2 text-sm text-muted-foreground">
          What your client gets
        </h2>
        <InvoiceDocument
          seller={settings}
          invoice={{
            number,
            currency,
            issueDate,
            dueDate,
            reference,
            taxRate: vatRate,
            discountType: discountType || null,
            discountValue,
            notes,
            ...(addingClient
              ? { clientName: newClient.name, clientEmail: newClient.email }
              : client
                ? {
                    clientName: client.name,
                    clientEmail: client.email,
                    clientCompany: client.company,
                    clientAddressLine1: client.addressLine1,
                    clientAddressLine2: client.addressLine2,
                    clientCity: client.city,
                    clientPostcode: client.postcode,
                    clientCountry: client.country,
                  }
                : {}),
            lineItems: lines,
          }}
        />
      </div>
    </form>
  );
}
