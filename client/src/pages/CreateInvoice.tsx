import { InvoiceForm } from "@/components/InvoiceForm";
import { Skeleton } from "@/components/ui/skeleton";
import { trpc } from "@/lib/trpc";

export default function CreateInvoicePage() {
  const settings = trpc.organization.settings.useQuery();
  const clients = trpc.clients.list.useQuery({ limit: 100, offset: 0 });
  if (settings.error || clients.error)
    return (
      <p role="alert" className="py-12 text-center text-muted-foreground">
        We couldn&apos;t load what this page needs. Refresh to try again.
      </p>
    );
  if (!settings.data || !clients.data)
    return <Skeleton className="h-[70vh] w-full" />;
  return <InvoiceForm settings={settings.data} clients={clients.data.items} />;
}
