import { invoiceTotals, type DiscountType } from "@shared/invoiceMath";
import { money, shortDate } from "@/lib/format";

export type InvoiceDocumentProps = {
  seller: {
    name: string;
    address?: string | null;
    billingEmail?: string | null;
    vatNumber?: string | null;
    logoUrl?: string | null;
    paymentDetails?: string | null;
  };
  invoice: {
    number: string;
    status?: string;
    currency: string;
    issueDate: string;
    dueDate: string;
    reference?: string | null;
    taxRate: number | string;
    discountType?: DiscountType | null;
    discountValue?: number | string;
    amountPaid?: number | string;
    notes?: string | null;
    clientName?: string | null;
    clientEmail?: string | null;
    clientCompany?: string | null;
    clientAddressLine1?: string | null;
    clientAddressLine2?: string | null;
    clientCity?: string | null;
    clientPostcode?: string | null;
    clientCountry?: string | null;
    lineItems: {
      description: string;
      quantity: number | string;
      unitPrice: number | string;
      taxRate?: number | string | null;
    }[];
  };
};

const lines = (...parts: (string | null | undefined)[]) =>
  parts.filter(Boolean).join("\n");

/**
 * The invoice as the client sees it: on screen while it is written, on the
 * invoice's own page, and on the client's link. It is paper, so it stays white
 * in dark mode. Keep it in step with server/pdfGenerator.ts.
 */
export function InvoiceDocument({ seller, invoice: i }: InvoiceDocumentProps) {
  const totals = invoiceTotals(
    i.lineItems.map(li => ({
      quantity: Number(li.quantity) || 0,
      unitPrice: Number(li.unitPrice) || 0,
      taxRate: li.taxRate == null ? null : Number(li.taxRate),
    })),
    {
      taxRate: Number(i.taxRate) || 0,
      discountType: i.discountType,
      discountValue: Number(i.discountValue) || 0,
    }
  );
  const fmt = (v: number | string) => money(v, i.currency);
  const paid = Number(i.amountPaid ?? 0);
  const settled = i.status === "paid";
  const taxed = totals.taxes.filter(t => t.rate > 0);
  const clientAddress = lines(
    i.clientCompany,
    i.clientAddressLine1,
    i.clientAddressLine2,
    [i.clientCity, i.clientPostcode].filter(Boolean).join(" "),
    i.clientCountry,
    i.clientEmail
  );
  const label = "text-[11px] text-[#6b7280]";

  return (
    <article
      aria-label={`Invoice ${i.number}`}
      className="@container relative overflow-hidden rounded-md border border-black/10 bg-white text-[13px] leading-relaxed text-[#374151] shadow-[0_1px_2px_rgba(0,0,0,.06),0_12px_32px_-16px_rgba(0,0,0,.35)]"
    >
      <div className="p-6 @md:p-10">
        <header className="flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0">
            {seller.logoUrl && (
              <img
                src={seller.logoUrl}
                alt=""
                className="mb-4 max-h-14 max-w-[180px] object-contain object-left"
              />
            )}
            <p className="text-[18px] font-semibold leading-tight text-[#111827]">
              {seller.name || "Your business"}
            </p>
            <p className="mt-1 whitespace-pre-line break-words">
              {lines(
                seller.address,
                seller.billingEmail,
                seller.vatNumber && `VAT no. ${seller.vatNumber}`
              )}
            </p>
          </div>
          <div className="@md:text-right">
            <p className={label}>Invoice</p>
            <p className="font-mono text-[17px] font-semibold text-[#111827]">
              {i.number}
            </p>
            {settled && <p className="font-semibold text-[#047857]">Paid</p>}
            {i.status === "void" && (
              <p className="font-semibold text-[#b91c1c]">Void</p>
            )}
          </div>
        </header>

        <div className="mt-8 grid gap-6 border-t border-[#e5e7eb] pt-5 @md:grid-cols-2">
          <div className="min-w-0">
            <p className={label}>Bill to</p>
            <p className="font-semibold text-[#111827]">
              {i.clientName || "Choose a client"}
            </p>
            <p className="whitespace-pre-line break-words">{clientAddress}</p>
          </div>
          <dl className="grid content-start gap-1">
            {[
              ["Issue date", i.issueDate && shortDate(i.issueDate)],
              ["Due date", i.dueDate && shortDate(i.dueDate)],
              ["Your reference", i.reference],
            ].map(
              ([k, v]) =>
                v && (
                  <div key={k} className="flex justify-between gap-4">
                    <dt className="text-[#6b7280]">{k}</dt>
                    <dd className="text-right text-[#111827]">{v}</dd>
                  </div>
                )
            )}
          </dl>
        </div>

        <table className="mt-8 w-full">
          <thead>
            <tr className="border-b border-[#111827] text-left">
              <th scope="col" className={`${label} pb-2 font-normal`}>
                Description
              </th>
              <th
                scope="col"
                className={`${label} hidden pb-2 text-right font-normal @md:table-cell`}
              >
                Qty
              </th>
              <th
                scope="col"
                className={`${label} hidden pb-2 text-right font-normal @md:table-cell`}
              >
                Unit price
              </th>
              <th
                scope="col"
                className={`${label} pb-2 text-right font-normal`}
              >
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {i.lineItems.map((li, n) => (
              <tr key={n} className="border-b border-[#e5e7eb] align-top">
                <td className="py-2.5 pr-3 text-[#111827]">
                  <span className="whitespace-pre-line break-words">
                    {li.description || (
                      <span className="text-[#9ca3af]">Description</span>
                    )}
                  </span>
                  <span className="block text-[12px] text-[#6b7280] @md:hidden">
                    {Number(li.quantity)} × {fmt(Number(li.unitPrice) || 0)}
                  </span>
                </td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums @md:table-cell">
                  {Number(li.quantity)}
                </td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums @md:table-cell">
                  {fmt(Number(li.unitPrice) || 0)}
                </td>
                <td className="py-2.5 text-right tabular-nums text-[#111827]">
                  {fmt(totals.lineAmounts[n])}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto mt-4 grid max-w-[300px] gap-1.5 tabular-nums">
          <Row k="Subtotal" v={fmt(totals.subtotal)} />
          {totals.discountAmount > 0 && (
            <Row
              k={
                i.discountType === "percent"
                  ? `Discount (${Number(i.discountValue)}%)`
                  : "Discount"
              }
              v={`-${fmt(totals.discountAmount)}`}
            />
          )}
          {taxed.map(t => (
            <Row
              key={t.rate}
              k={
                totals.taxes.length > 1
                  ? `VAT ${t.rate}% on ${fmt(t.net)}`
                  : `VAT (${t.rate}%)`
              }
              v={fmt(t.tax)}
            />
          ))}
          {!settled && paid > 0 && (
            <>
              <Row k="Total" v={fmt(totals.total)} />
              <Row k="Paid so far" v={`-${fmt(paid)}`} />
            </>
          )}
          <div className="mt-1 flex justify-between gap-4 border-t border-[#111827] pt-2.5 text-[17px] font-semibold text-[#111827]">
            <dt>{settled ? "Total paid" : "Total due"}</dt>
            <dd>{fmt(settled ? totals.total : totals.total - paid)}</dd>
          </div>
        </dl>

        {!settled && i.status !== "void" && seller.paymentDetails && (
          <section className="mt-8">
            <h3 className={label}>How to pay</h3>
            <p className="whitespace-pre-line break-words">
              {seller.paymentDetails}
            </p>
          </section>
        )}
        {i.notes && (
          <section className="mt-6">
            <h3 className={label}>Notes</h3>
            <p className="whitespace-pre-line break-words">{i.notes}</p>
          </section>
        )}
      </div>
    </article>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt>{k}</dt>
      <dd className="text-[#111827]">{v}</dd>
    </div>
  );
}
