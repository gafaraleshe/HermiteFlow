import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash2 } from "lucide-react";

export type LineItemForm = {
  description: string;
  quantity: number;
  unitPrice: number;
};

export const emptyLine = (): LineItemForm => ({
  description: "",
  quantity: 1,
  unitPrice: 0,
});

const gbp = (value: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(
    value
  );

/** Shared by the new-invoice and edit-invoice forms. Stacks on a phone. */
export function LineItemsEditor({
  items,
  onChange,
}: {
  items: LineItemForm[];
  onChange: (items: LineItemForm[]) => void;
}) {
  const set = (index: number, patch: Partial<LineItemForm>) =>
    onChange(items.map((it, i) => (i === index ? { ...it, ...patch } : it)));

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Line items</CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...items, emptyLine()])}
        >
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Add item
        </Button>
      </CardHeader>
      <CardContent className="divide-y">
        {items.map((item, i) => {
          const n = i + 1;
          return (
            <div
              key={i}
              role="group"
              aria-label={`Line item ${n}`}
              className="grid grid-cols-2 items-end gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[1fr_90px_130px_120px_36px]"
            >
              <div className="col-span-2 space-y-1.5 md:col-span-1">
                <Label htmlFor={`line-description-${i}`}>Description</Label>
                <Input
                  id={`line-description-${i}`}
                  maxLength={500}
                  value={item.description}
                  onChange={e => set(i, { description: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`line-quantity-${i}`}>Quantity</Label>
                <Input
                  id={`line-quantity-${i}`}
                  type="number"
                  inputMode="decimal"
                  min={0.01}
                  step="0.01"
                  required
                  value={item.quantity}
                  onChange={e => set(i, { quantity: Number(e.target.value) })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`line-price-${i}`}>Unit price (£)</Label>
                <Input
                  id={`line-price-${i}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  required
                  value={item.unitPrice}
                  onChange={e => set(i, { unitPrice: Number(e.target.value) })}
                />
              </div>
              <div className="flex h-9 items-center font-mono text-sm font-medium md:justify-end">
                {gbp(item.quantity * item.unitPrice)}
              </div>
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove line item ${n}`}
                  disabled={items.length <= 1}
                  onClick={() => onChange(items.filter((_, j) => j !== i))}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
