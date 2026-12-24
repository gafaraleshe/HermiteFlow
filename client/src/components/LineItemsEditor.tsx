import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useRef } from "react";
import { invoiceTotals } from "@shared/invoiceMath";
import { money } from "@/lib/format";
import { trpc } from "@/lib/trpc";

export type LineItemForm = {
  description: string;
  /** Kept as typed, so clearing a box doesn't put a 0 in it. */
  quantity: string;
  unitPrice: string;
  /** Blank uses the invoice's VAT rate. */
  taxRate: string;
};

export const emptyLine = (): LineItemForm => ({
  description: "",
  quantity: "1",
  unitPrice: "",
  taxRate: "",
});

export const toLineInput = (l: LineItemForm) => ({
  description: l.description.trim(),
  quantity: Number(l.quantity) || 0,
  unitPrice: Number(l.unitPrice) || 0,
  taxRate: l.taxRate.trim() === "" ? null : Number(l.taxRate),
});

/** The rows of an invoice. Stacks on a phone; Enter adds the next line. */
export function LineItemsEditor({
  items,
  onChange,
  currency,
  taxRate,
  perLineTax,
}: {
  items: LineItemForm[];
  onChange: (items: LineItemForm[]) => void;
  currency: string;
  taxRate: number;
  /** Show a VAT box on every line. */
  perLineTax: boolean;
}) {
  const { data: suggestions } = trpc.invoice.suggestions.useQuery(undefined, {
    staleTime: 60_000,
  });
  const root = useRef<HTMLDivElement>(null);
  const set = (index: number, patch: Partial<LineItemForm>) =>
    onChange(items.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  const add = () => {
    onChange([...items, emptyLine()]);
    requestAnimationFrame(() =>
      root.current
        ?.querySelector<HTMLInputElement>(`#line-description-${items.length}`)
        ?.focus()
    );
  };
  const move = (from: number, to: number) => {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };

  return (
    <Card ref={root}>
      <CardHeader>
        <CardTitle className="text-base">
          What you&apos;re billing for
        </CardTitle>
      </CardHeader>
      <CardContent className="divide-y">
        <datalist id="line-suggestions">
          {suggestions?.map(s => (
            <option key={s.description} value={s.description}>
              {money(s.unitPrice, currency)}
            </option>
          ))}
        </datalist>
        {items.map((item, i) => {
          const n = i + 1;
          const amount = invoiceTotals([toLineInput(item)], { taxRate: 0 });
          return (
            <div
              key={i}
              role="group"
              aria-label={`Line ${n}`}
              className="space-y-3 py-4 first:pt-0"
              onKeyDown={e => {
                if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
                  e.preventDefault();
                  if (i === items.length - 1) add();
                }
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor={`line-description-${i}`}>Description</Label>
                <Input
                  id={`line-description-${i}`}
                  list="line-suggestions"
                  autoComplete="off"
                  maxLength={500}
                  value={item.description}
                  onChange={e => {
                    const description = e.target.value;
                    const known = suggestions?.find(
                      s => s.description === description
                    );
                    set(i, {
                      description,
                      ...(known && !item.unitPrice
                        ? { unitPrice: String(known.unitPrice) }
                        : {}),
                    });
                  }}
                />
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-20 space-y-1.5">
                  <Label htmlFor={`line-quantity-${i}`}>Quantity</Label>
                  <Input
                    id={`line-quantity-${i}`}
                    type="number"
                    inputMode="decimal"
                    min={0.01}
                    max={100000}
                    step="0.01"
                    required
                    value={item.quantity}
                    onChange={e => set(i, { quantity: e.target.value })}
                  />
                </div>
                <div className="w-28 space-y-1.5 sm:w-32">
                  <Label htmlFor={`line-price-${i}`}>Price ({currency})</Label>
                  <Input
                    id={`line-price-${i}`}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={1000000}
                    step="0.01"
                    required={Boolean(item.description.trim())}
                    value={item.unitPrice}
                    onChange={e => set(i, { unitPrice: e.target.value })}
                  />
                </div>
                {perLineTax && (
                  <div className="w-24 space-y-1.5">
                    <Label htmlFor={`line-tax-${i}`}>VAT %</Label>
                    <Input
                      id={`line-tax-${i}`}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={100}
                      step="0.01"
                      placeholder={String(taxRate)}
                      value={item.taxRate}
                      onChange={e => set(i, { taxRate: e.target.value })}
                    />
                  </div>
                )}
                <span className="flex h-9 min-w-24 flex-1 items-center justify-end font-mono text-sm font-medium tabular-nums">
                  {money(amount.subtotal, currency)}
                </span>
                <span className="flex h-9 items-center">
                  {items.length > 1 && (
                    <>
                      <IconButton
                        label={`Move line ${n} up`}
                        disabled={i === 0}
                        onClick={() => move(i, i - 1)}
                      >
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                      </IconButton>
                      <IconButton
                        label={`Move line ${n} down`}
                        disabled={i === items.length - 1}
                        onClick={() => move(i, i + 1)}
                      >
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                      </IconButton>
                    </>
                  )}
                  <IconButton
                    label={`Remove line ${n}`}
                    disabled={items.length <= 1}
                    onClick={() => onChange(items.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </IconButton>
                </span>
              </div>
            </div>
          );
        })}
        <div className="pt-4">
          <Button type="button" variant="outline" size="sm" onClick={add}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Add line
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function IconButton({
  label,
  children,
  ...props
}: { label: string } & React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      className="h-8 w-8 text-muted-foreground"
      {...props}
    >
      {children}
    </Button>
  );
}
