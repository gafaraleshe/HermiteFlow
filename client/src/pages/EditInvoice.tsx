import { useParams } from "wouter";
import { InvoiceForm } from "@/components/InvoiceForm";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";

export default function EditInvoicePage() {
  const id = useParams<{ id: string }>().id ?? "";
  const invoice = trpc.invoice.getById.useQuery({ id }, { enabled: !!id });
  const settings = trpc.organization.settings.useQuery();
  const clients = trpc.clients.list.useQuery({ limit: 100, offset: 0 });
  const failed = invoice.error ?? settings.error ?? clients.error;
  if (failed)
    return (
      <p role="alert" className="py-12 text-center text-muted-foreground">
        {failed.message}
      </p>
    );
  if (!invoice.data || !settings.data || !clients.data)
    return <Skeleton className="h-[70vh] w-full" />;

  // A client past the first hundred still has to appear in the list.
  const known = clients.data.items.some(c => c.id === invoice.data.clientId);
  const items = known
    ? clients.data.items
    : [
        {
          ...clients.data.items[0],
          id: invoice.data.clientId,
          name: invoice.data.clientName ?? "Client",
          email: invoice.data.clientEmail ?? "",
          company: invoice.data.clientCompany,
          addressLine1: invoice.data.clientAddressLine1,
          addressLine2: invoice.data.clientAddressLine2,
          city: invoice.data.clientCity,
          postcode: invoice.data.clientPostcode,
          country: invoice.data.clientCountry,
        },
        ...clients.data.items,
      ];
  return (
    <InvoiceForm
      key={id}
      invoice={invoice.data}
      settings={settings.data}
      clients={items}
    />
  );
}
