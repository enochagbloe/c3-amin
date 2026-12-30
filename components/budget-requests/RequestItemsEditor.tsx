"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BudgetItem } from "@/lib/budget-requests/items";
export default function RequestItemsEditor({
  items,
  onChange,
  disabled,
}: {
  items: BudgetItem[];
  onChange: (items: BudgetItem[]) => void;
  disabled: boolean;
}) {
  function update(
    index: number,
    field: "title" | "description" | "amount",
    value: string,
  ) {
    onChange(
      items.map((item, i) =>
        i === index ? { ...item, [field]: value } : item,
      ),
    );
  }
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Budget items</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Send the whole list in one request. Add or remove items as needed.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={disabled || items.length >= 50}
          onClick={() =>
            onChange([
              ...items,
              {
                id: crypto.randomUUID(),
                title: "",
                description: "",
                amount: "",
              },
            ])
          }
        >
          Add item
        </Button>
      </div>
      {items.map((item, index) => (
        <fieldset
          key={item.id ?? index}
          disabled={disabled}
          className="space-y-3 bg-muted/20 p-4"
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Item {index + 1}</p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled || items.length === 1}
              onClick={() => onChange(items.filter((_, i) => i !== index))}
            >
              Remove item {index + 1}
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
            <div>
              <Label htmlFor={`item-title-${index}`}>Item name</Label>
              <Input
                id={`item-title-${index}`}
                value={item.title}
                required
                minLength={3}
                maxLength={150}
                onChange={(e) => update(index, "title", e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor={`item-amount-${index}`}>Amount</Label>
              <Input
                id={`item-amount-${index}`}
                value={item.amount}
                inputMode="decimal"
                required
                onChange={(e) => update(index, "amount", e.target.value)}
              />
            </div>
          </div>
          <div>
            <Label htmlFor={`item-purpose-${index}`}>Purpose / reason</Label>
            <Input
              id={`item-purpose-${index}`}
              value={item.description}
              required
              minLength={3}
              maxLength={2000}
              onChange={(e) => update(index, "description", e.target.value)}
            />
          </div>
        </fieldset>
      ))}
      <p className="text-xs text-muted-foreground">
        Up to 50 items per request. The total is calculated automatically in one
        currency.
      </p>
    </section>
  );
}
