import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";

type Form = {
  name: string;
  address: string;
  billingEmail: string;
  vatNumber: string;
  defaultVatRate: string;
  paymentDetails: string;
};

export default function SettingsPage() {
  const utils = trpc.useUtils();
  const { user } = useAuth();
  const canEdit = user?.role === "owner" || user?.role === "admin";
  const { data, error } = trpc.organization.settings.useQuery();
  const [form, setForm] = useState<Form | null>(null);

  useEffect(() => {
    if (data && !form)
      setForm({
        name: data.name,
        address: data.address ?? "",
        billingEmail: data.billingEmail ?? "",
        vatNumber: data.vatNumber ?? "",
        defaultVatRate: String(data.defaultVatRate),
        paymentDetails: data.paymentDetails ?? "",
      });
  }, [data, form]);

  const save = trpc.organization.updateSettings.useMutation({
    onSuccess: () => {
      toast.success("Settings saved");
      utils.organization.settings.invalidate();
      utils.auth.me.invalidate();
    },
    onError: err => toast.error(err.message),
  });

  if (error)
    return (
      <p role="alert" className="py-12 text-center text-muted-foreground">
        We couldn&apos;t load your settings. Refresh the page to try again.
      </p>
    );
  if (!form) return <Skeleton className="h-96 w-full max-w-2xl" />;

  const bind = (key: keyof Form) => ({
    id: key,
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm({ ...form, [key]: e.target.value }),
  });

  return (
    <form
      className="max-w-2xl space-y-6"
      onSubmit={e => {
        e.preventDefault();
        save.mutate({ ...form, defaultVatRate: Number(form.defaultVatRate) });
      }}
    >
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          These details appear on your invoices.
        </p>
      </div>
      <fieldset disabled={!canEdit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your business</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Business name</Label>
              <Input required maxLength={255} {...bind("name")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="address">Address</Label>
              <Textarea rows={3} maxLength={500} {...bind("address")} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="billingEmail">Email for replies</Label>
              <Input type="email" maxLength={320} {...bind("billingEmail")} />
              <p className="text-xs text-muted-foreground">
                Clients who reply to an invoice reach this address.
              </p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">VAT and payment</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="defaultVatRate">Usual VAT rate (%)</Label>
                <Input
                  type="number"
                  required
                  min={0}
                  max={100}
                  step="0.01"
                  {...bind("defaultVatRate")}
                />
                <p className="text-xs text-muted-foreground">
                  Use 0 if you aren&apos;t VAT registered.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="vatNumber">VAT number</Label>
                <Input maxLength={32} {...bind("vatNumber")} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="paymentDetails">How clients pay you</Label>
              <Textarea
                rows={4}
                maxLength={1000}
                placeholder={"Account name\nSort code\nAccount number"}
                {...bind("paymentDetails")}
              />
              <p className="text-xs text-muted-foreground">
                Printed on every unpaid invoice and included in the email.
              </p>
            </div>
          </CardContent>
        </Card>
      </fieldset>
      {canEdit ? (
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save settings"}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">
          Only an owner or admin can change these.
        </p>
      )}
    </form>
  );
}
