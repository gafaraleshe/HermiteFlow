import { useEffect, useRef } from "react";
import { useParams } from "wouter";
import { toast } from "sonner";
import { HermiteMark } from "@/brand/HermiteMark";
import { InvoiceDocument } from "@/components/InvoiceDocument";
import { downloadPdf } from "@/lib/download";
import { dueLabel, money, shortDate } from "@/lib/format";
import { trpc } from "@/lib/trpc";

/** Set by the app, so a seller looking at their own link isn't counted. */
const isMember = () => {
  try {
    return localStorage.getItem("hermiteflow:member") === "1";
  } catch {
    return false;
  }
};

const btn =
  "inline-flex min-h-11 whitespace-nowrap items-center justify-center rounded-md px-5 text-[15px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0b7f72]";

/** What a client sees when they open their invoice. No account needed. */
export default function PublicInvoicePage() {
  const token = useParams<{ token: string }>().token ?? "";
  const { data, error, isLoading } = trpc.publicInvoice.get.useQuery(
    { token },
    { retry: (n, err) => n < 2 && !err.data?.code?.match(/NOT_FOUND|BAD_REQ/) }
  );
  const viewed = trpc.publicInvoice.viewed.useMutation();
  const counted = useRef(false);
  const pdf = trpc.publicInvoice.pdf.useMutation({
    onSuccess: file => downloadPdf(file.filename, file.base64),
    onError: () =>
      toast.error("The PDF didn't download. Please try again in a minute."),
  });

  useEffect(() => {
    // The link is the key to the invoice, so keep it out of search engines.
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.append(meta);
    return () => meta.remove();
  }, []);
  useEffect(() => {
    if (!data) return;
    document.title = `Invoice ${data.invoice.number} from ${data.seller.name}`;
    const preview = new URLSearchParams(window.location.search).has("preview");
    if (counted.current || preview || isMember()) return;
    counted.current = true;
    viewed.mutate({ token });
  }, [data, token, viewed]);

  if (isLoading)
    return (
      <div role="status" className="min-h-screen bg-[#eef1f1] p-4 sm:p-10">
        <span className="sr-only">Loading invoice</span>
        <div className="mx-auto h-[80vh] max-w-[820px] animate-pulse rounded-md bg-white" />
      </div>
    );
  if (!data)
    return (
      <main className="grid min-h-screen place-items-center bg-[#eef1f1] p-6 text-center text-[#374151]">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">
            {error?.data?.code === "INTERNAL_SERVER_ERROR"
              ? "We couldn't load this invoice"
              : "This invoice isn't available"}
          </h1>
          <p className="mt-2 max-w-[40ch]">
            {error?.data?.code === "INTERNAL_SERVER_ERROR"
              ? "Please try again in a few minutes."
              : "Check you have the whole link, or ask the sender for a new one."}
          </p>
        </div>
      </main>
    );

  const { seller, invoice } = data;
  const open = invoice.status === "sent" || invoice.status === "overdue";
  return (
    <div className="min-h-screen bg-[#eef1f1] text-[#374151] [color-scheme:light]">
      <main className="mx-auto max-w-[820px] px-4 py-6 sm:py-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-5 print:hidden">
          <div>
            <h1 className="text-[15px]">
              Invoice from{" "}
              <strong className="text-[#111827]">{seller.name}</strong>
            </h1>
            <p className="mt-1 text-[34px] font-semibold leading-none tracking-tight tabular-nums text-[#111827]">
              {money(open ? invoice.balance : invoice.total, invoice.currency)}
            </p>
            <p
              className={`mt-2 text-[15px] ${invoice.status === "overdue" ? "font-semibold text-[#b91c1c]" : ""}`}
            >
              {open
                ? `${dueLabel(invoice.dueDate)}, ${shortDate(invoice.dueDate)}`
                : invoice.status === "paid"
                  ? "Paid. Thank you."
                  : "Cancelled. Nothing to pay."}
            </p>
          </div>
          <div className="flex w-full gap-3 sm:w-auto">
            <button
              type="button"
              disabled={pdf.isPending}
              onClick={() => pdf.mutate({ token })}
              className={`${btn} flex-1 border border-[#9ca3af] bg-white text-[#111827] hover:bg-[#f9fafb] disabled:opacity-60`}
            >
              {pdf.isPending ? "Preparing…" : "Download PDF"}
            </button>
            {open && seller.paymentLinkUrl && (
              <a
                href={seller.paymentLinkUrl}
                rel="noreferrer"
                className={`${btn} flex-1 bg-[#0b7f72] text-white hover:bg-[#096a5f]`}
              >
                Pay now
              </a>
            )}
          </div>
        </div>

        <InvoiceDocument seller={seller} invoice={invoice} />

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#4b5563] print:hidden">
          {seller.billingEmail ? (
            <a
              className="underline underline-offset-4"
              href={`mailto:${seller.billingEmail}?subject=${encodeURIComponent(`Invoice ${invoice.number}`)}`}
            >
              Ask {seller.name} a question
            </a>
          ) : (
            <span />
          )}
          <a href="/" className="inline-flex items-center gap-2">
            <HermiteMark size={14} product="flow" title="" />
            Sent with HermiteFlow
          </a>
        </footer>
      </main>
    </div>
  );
}
