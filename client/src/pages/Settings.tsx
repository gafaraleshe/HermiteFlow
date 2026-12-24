import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { CURRENCIES } from "@shared/invoiceMath";
import type { AppRouter } from "../../../server/routers";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";

type Data = inferRouterOutputs<AppRouter>["organization"]["settings"];
type Save = inferRouterInputs<AppRouter>["organization"]["updateSettings"];

const toForm = (d: Data) => ({
  name: d.name,
  address: d.address ?? "",
  billingEmail: d.billingEmail ?? "",
  vatNumber: d.vatNumber ?? "",
  defaultVatRate: String(d.defaultVatRate),
  defaultCurrency: d.defaultCurrency,
  paymentDetails: d.paymentDetails ?? "",
  paymentLinkUrl: d.paymentLinkUrl ?? "",
  invoicePrefix: d.invoicePrefix,
  defaultNotes: d.defaultNotes ?? "",
  logoUrl: d.logoUrl,
  autoReminders: d.autoReminders,
  reminderDays: d.reminderDays,
});
type Form = ReturnType<typeof toForm>;
type TextKey = {
  [K in keyof Form]: Form[K] extends string ? K : never;
}[keyof Form];

const REMINDER_CHOICES: [number, string][] = [
  [-7, "7 days before it's due"],
  [-3, "3 days before"],
  [0, "On the day"],
  [3, "3 days late"],
  [10, "10 days late"],
  [30, "30 days late"],
];

/** Shrink a logo to what an invoice needs, so any reasonable image works. */
async function readLogo(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 600 / image.width, 240 / image.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  // PNG keeps a transparent background; a photo is far smaller as a JPEG.
  const png = canvas.toDataURL("image/png");
  return png.length < 380_000 ? png : canvas.toDataURL("image/jpeg", 0.85);
}

export default function SettingsPage() {
  const utils = trpc.useUtils();
  const { user } = useAuth();
  const canEdit = user?.role === "owner" || user?.role === "admin";
  const { data, error } = trpc.organization.settings.useQuery();
  const [form, setForm] = useState<Form | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (data && !form) setForm(toForm(data));
  }, [data, form]);

  const save = trpc.organization.updateSettings.useMutation({
    onSuccess: () => {
      toast.success("Settings saved");
      utils.organization.settings.invalidate();
      utils.dashboard.invalidate();
      utils.auth.me.invalidate();
    },
    onError: err => toast.error(readable(err.message)),
  });

  if (error)
    return (
      <p role="alert" className="py-12 text-center text-muted-foreground">
        We couldn&apos;t load your settings. Refresh the page to try again.
      </p>
    );
  if (!form || !data) return <Skeleton className="h-96 w-full max-w-2xl" />;

  const change = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const bind = (key: TextKey) => ({
    id: key,
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      change({ [key]: e.target.value }),
  });
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(data));

  return (
    <form
      className="max-w-2xl space-y-6"
      onSubmit={e => {
        e.preventDefault();
        save.mutate({
          ...form,
          defaultVatRate: Number(form.defaultVatRate),
        } as Save);
      }}
    >
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
      <fieldset disabled={!canEdit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your business</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="grid h-20 w-40 place-items-center rounded-md border bg-white p-2">
                {form.logoUrl ? (
                  <img
                    src={form.logoUrl}
                    alt="Your logo"
                    className="max-h-16 max-w-36 object-contain"
                  />
                ) : (
                  <span className="text-xs text-[#6b7280]">No logo</span>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  ref={logoInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Logo file"
                  onChange={async e => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      change({ logoUrl: await readLogo(file) });
                    } catch {
                      toast.error("That image couldn't be read. Try a PNG.");
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => logoInput.current?.click()}
                >
                  {form.logoUrl ? "Change logo" : "Add a logo"}
                </Button>
                {form.logoUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => change({ logoUrl: null })}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
            <Field label="Business name" htmlFor="name">
              <Input required maxLength={255} {...bind("name")} />
            </Field>
            <Field label="Address" htmlFor="address">
              <Textarea rows={3} maxLength={500} {...bind("address")} />
            </Field>
            <Field
              label="Email for replies"
              htmlFor="billingEmail"
              hint="Clients who reply to an invoice reach this address."
            >
              <Input type="email" maxLength={320} {...bind("billingEmail")} />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Getting paid</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field
              label="Payment details"
              htmlFor="paymentDetails"
              hint="Printed on every unpaid invoice and included in the email."
            >
              <Textarea
                rows={4}
                maxLength={1000}
                placeholder={"Account name\nSort code\nAccount number"}
                {...bind("paymentDetails")}
              />
            </Field>
            <Field
              label="Payment page"
              htmlFor="paymentLinkUrl"
              hint="Have a Stripe, PayPal, SumUp or Monzo link? It becomes a Pay now button for your clients. Record the payment here when it arrives."
            >
              <Input
                type="url"
                maxLength={500}
                placeholder="https://"
                {...bind("paymentLinkUrl")}
              />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Automatic reminders</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-center gap-3 text-sm">
              <Switch
                checked={form.autoReminders}
                disabled={!canEdit}
                onCheckedChange={autoReminders => change({ autoReminders })}
              />
              Email clients about unpaid invoices for me
            </label>
            {form.autoReminders && (
              <div className="grid gap-2 sm:grid-cols-2">
                {REMINDER_CHOICES.map(([day, label]) => (
                  <label key={day} className="flex items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-primary"
                      checked={form.reminderDays.includes(day)}
                      onChange={e =>
                        change({
                          reminderDays: e.target.checked
                            ? [...form.reminderDays, day].sort((a, b) => a - b)
                            : form.reminderDays.filter(d => d !== day),
                        })
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              They go out in the morning, stop when an invoice is paid, and can
              be switched off for a single invoice.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">New invoices start with</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="VAT rate (%)"
                htmlFor="defaultVatRate"
                hint="Use 0 if you aren't VAT registered."
              >
                <Input
                  type="number"
                  required
                  min={0}
                  max={100}
                  step="0.01"
                  {...bind("defaultVatRate")}
                />
              </Field>
              <Field label="VAT number" htmlFor="vatNumber">
                <Input maxLength={32} {...bind("vatNumber")} />
              </Field>
              <Field label="Currency" htmlFor="defaultCurrency">
                <select
                  className="border-input bg-background dark:bg-input/30 h-9 w-full rounded-md border px-3 text-sm"
                  id="defaultCurrency"
                  value={form.defaultCurrency}
                  onChange={e => change({ defaultCurrency: e.target.value })}
                >
                  {CURRENCIES.map(c => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field
                label="Number prefix"
                htmlFor="invoicePrefix"
                hint={`Next: ${form.invoicePrefix}-${new Date().getFullYear()}-${String(data.nextInvoiceSeq).padStart(3, "0")}`}
              >
                <Input
                  required
                  maxLength={12}
                  pattern="[A-Za-z0-9\-]+"
                  title="Letters, numbers and dashes"
                  {...bind("invoicePrefix")}
                />
              </Field>
            </div>
            <Field label="Notes" htmlFor="defaultNotes">
              <Textarea
                rows={3}
                maxLength={2000}
                placeholder="For example, your terms or a thank-you"
                {...bind("defaultNotes")}
              />
            </Field>
          </CardContent>
        </Card>
      </fieldset>
      {canEdit ? (
        <div className="sticky bottom-0 -mx-4 flex items-center gap-4 border-t bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
          <Button type="submit" disabled={save.isPending || !dirty}>
            {save.isPending ? "Saving…" : "Save settings"}
          </Button>
          {dirty && (
            <span className="text-sm text-muted-foreground">
              You have unsaved changes
            </span>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Only an owner or admin can change these.
        </p>
      )}
    </form>
  );
}

/** Validation errors arrive as a JSON list; show the first one's message. */
function readable(message: string): string {
  try {
    return JSON.parse(message)[0].message;
  } catch {
    return message;
  }
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
