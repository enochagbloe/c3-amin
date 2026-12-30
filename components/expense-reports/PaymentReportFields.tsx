"use client";
import {
  allocationColumns,
  type PaymentReportInput,
} from "@/lib/expense-reports/validation";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
export default function PaymentReportFields({
  value,
  onChange,
  disabled = false,
  prefix = "payment",
}: {
  value: PaymentReportInput;
  onChange: (value: PaymentReportInput) => void;
  disabled?: boolean;
  prefix?: string;
}) {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {(["pcv", "code"] as const).map((key) => (
          <div key={key}>
            <Label htmlFor={`${prefix}-${key}`}>
              {key.toUpperCase()} (optional)
            </Label>
            <Input
              id={`${prefix}-${key}`}
              value={value[key]}
              maxLength={100}
              disabled={disabled}
              onChange={(e) => onChange({ ...value, [key]: e.target.value })}
            />
          </div>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        Enter the payment amount in its matching column, or split it across
        columns. The total must equal the approved amount.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {allocationColumns.map((column) => (
          <div key={column.key}>
            <Label htmlFor={`${prefix}-${column.key}`}>{column.label}</Label>
            <Input
              id={`${prefix}-${column.key}`}
              inputMode="decimal"
              value={value.allocations[column.key]}
              disabled={disabled}
              onChange={(e) =>
                onChange({
                  ...value,
                  allocations: {
                    ...value.allocations,
                    [column.key]: e.target.value,
                  },
                })
              }
            />
          </div>
        ))}
      </div>
      <div>
        <Label htmlFor={`${prefix}-comments`}>COMMENTS (optional)</Label>
        <textarea
          id={`${prefix}-comments`}
          value={value.comments}
          maxLength={2000}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, comments: e.target.value })}
          className="mt-1 min-h-20 w-full border bg-background p-2 text-sm"
        />
      </div>
    </div>
  );
}
