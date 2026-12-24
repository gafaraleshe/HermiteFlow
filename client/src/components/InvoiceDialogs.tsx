import { useState } from "react";
import { toast } from "sonner";
import type { inferRouterOutputs } from "@trpc/server";
import { FREQUENCIES } from "@shared/invoiceMath";
import type { AppRouter } from "../../../server/routers";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { localDay, money } from "@/lib/format";
import { trpc } from "@/lib/trpc";

type Invoice = inferRouterOutputs<AppRouter>["invoice"]["getById"];
type Props = { invoice: Invoice; onClose: () => void };

const selectClass =
  "border-input bg-background dark:bg-input/30 h-9 w-full rounded-md border px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

export const FREQUENCY_LABEL: Record<(typeof FREQUENCIES)[number], string> = {
  weekly: "Every week",
  monthly: "Every month",
  quarterly: "Every 3 months",
  yearly: "Every year",
};

export const METHOD_LABEL: Record<string, string> = {
  bank_transfer: "Bank transfer",
  card: "Card",
  cash: "Cash",
  paypal: "PayPal",
  other: "Other",
};

function useRefresh() {
  const utils = trpc.useUtils();
  return () => {
    utils.invoice.invalidate();
    utils.dashboard.invalidate();
    utils.recurring.invalidate();
  };
}

export function PaymentDialog({ invoice, onClose }: Props) {
  const refresh = useRefresh();
  const [amount, setAmount] = useState(String(invoice.balance));
  const [paidOn, setPaidOn] = useState(localDay());
  const [method, setMethod] = useState("bank_transfer");
  const [reference, setReference] = useState("");
  const record = trpc.invoice.recordPayment.useMutation({
    onSuccess: inv => {
      toast.success(
        inv?.status === "paid"
          ? "Paid in full"
          : `Recorded. ${money(inv?.balance ?? 0, invoice.currency)} still to come`
      );
      refresh();
      onClose();
    },
    onError: err => toast.error(err.message),
  });
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record a payment</DialogTitle>
          <DialogDescription>
            {money(invoice.balance, invoice.currency)} is owed. Enter less for a
            deposit or part payment.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={e => {
            e.preventDefault();
            record.mutate({
              invoiceId: invoice.id,
              amount: Number(amount),
              paidOn,
              method: method as "bank_transfer",
              reference: reference.trim() || undefined,
            });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="payment-amount">
                Amount ({invoice.currency})
              </Label>
              <Input
                id="payment-amount"
                type="number"
                inputMode="decimal"
                required
                min={0.01}
                max={invoice.balance}
                step="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payment-date">Date received</Label>
              <Input
                id="payment-date"
                type="date"
                required
                max={localDay()}
                value={paidOn}
                onChange={e => setPaidOn(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payment-method">How they paid</Label>
              <select
                id="payment-method"
                className={selectClass}
                value={method}
                onChange={e => setMethod(e.target.value)}
              >
                {Object.entries(METHOD_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payment-reference">Reference (optional)</Label>
              <Input
                id="payment-reference"
                maxLength={255}
                value={reference}
                onChange={e => setReference(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={record.isPending}>
              {record.isPending ? "Saving…" : "Record payment"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SendDialog({ invoice, onClose }: Props) {
  const refresh = useRefresh();
  const reminder = invoice.status === "sent" || invoice.status === "overdue";
  const [to, setTo] = useState(invoice.clientEmail ?? "");
  const [message, setMessage] = useState("");
  const [asReminder, setAsReminder] = useState(reminder);
  const send = trpc.invoice.sendEmail.useMutation({
    onSuccess: data => {
      toast.success(`Sent to ${data.sentTo}`);
      refresh();
      onClose();
    },
    onError: err => toast.error(err.message),
  });
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {reminder ? "Email the client again" : `Send ${invoice.number}`}
          </DialogTitle>
          <DialogDescription>
            They get the PDF, a link to view it online and how to pay you.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={e => {
            e.preventDefault();
            send.mutate({
              id: invoice.id,
              to: to.trim(),
              message: message.trim() || undefined,
              reminder: reminder && asReminder,
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="send-to">To</Label>
            <Input
              id="send-to"
              type="email"
              required
              value={to}
              onChange={e => setTo(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="send-message">Message (optional)</Label>
            <Textarea
              id="send-message"
              rows={4}
              maxLength={5000}
              placeholder="Leave blank to use our standard wording"
              value={message}
              onChange={e => setMessage(e.target.value)}
            />
          </div>
          {reminder && (
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={asReminder} onCheckedChange={setAsReminder} />
              Word it as a payment reminder
            </label>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={send.isPending}>
              {send.isPending
                ? "Sending…"
                : reminder && asReminder
                  ? "Send reminder"
                  : "Send invoice"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RepeatDialog({ invoice, onClose }: Props) {
  const refresh = useRefresh();
  const [frequency, setFrequency] =
    useState<(typeof FREQUENCIES)[number]>("monthly");
  const [nextRunDate, setNextRunDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1, 1);
    return [d.getFullYear(), d.getMonth() + 1, 1]
      .map(n => String(n).padStart(2, "0"))
      .join("-");
  });
  const [endDate, setEndDate] = useState("");
  const [autoSend, setAutoSend] = useState(false);
  const create = trpc.recurring.create.useMutation({
    onSuccess: () => {
      toast.success("It will repeat. See it under Repeating");
      refresh();
      onClose();
    },
    onError: err => toast.error(err.message),
  });
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Repeat this invoice</DialogTitle>
          <DialogDescription>
            A new invoice with the same client, lines and terms each time.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={e => {
            e.preventDefault();
            create.mutate({
              invoiceId: invoice.id,
              frequency,
              nextRunDate,
              endDate: endDate || null,
              autoSend,
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="repeat-frequency">How often</Label>
            <select
              id="repeat-frequency"
              className={selectClass}
              value={frequency}
              onChange={e => setFrequency(e.target.value as typeof frequency)}
            >
              {FREQUENCIES.map(f => (
                <option key={f} value={f}>
                  {FREQUENCY_LABEL[f]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="repeat-next">Next invoice on</Label>
              <Input
                id="repeat-next"
                type="date"
                required
                min={localDay(1)}
                value={nextRunDate}
                onChange={e => setNextRunDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="repeat-end">Stop after (optional)</Label>
              <Input
                id="repeat-end"
                type="date"
                min={nextRunDate}
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
              />
            </div>
          </div>
          <label className="flex items-start gap-3 text-sm">
            <Switch checked={autoSend} onCheckedChange={setAutoSend} />
            <span>
              Email it to the client automatically
              <span className="block text-muted-foreground">
                When off, each one waits as a draft for you to check.
              </span>
            </span>
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Saving…" : "Start repeating"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
