import { Field, inputClass, selectClass } from "@/components/form/Field";
import { cn } from "@/lib/cn";
import type { ManualDiscountType } from "@/lib/manualDiscount";

export function ManualDiscountFields({
  type,
  value,
  onType,
  onValue,
}: {
  type: ManualDiscountType;
  value: string;
  onType: (t: ManualDiscountType) => void;
  onValue: (v: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-3 sm:gap-4">
      <Field label="Discount">
        <select
          value={type}
          onChange={(e) => onType(e.target.value as ManualDiscountType)}
          className={selectClass}
        >
          <option value="FLAT">Flat (₹)</option>
          <option value="PERCENT">Percent (%)</option>
        </select>
      </Field>
      <Field label={type === "FLAT" ? "Amount (₹)" : "Percent"}>
        <input
          type="number"
          min={0}
          max={type === "PERCENT" ? 100 : undefined}
          step={type === "FLAT" ? "1" : "0.01"}
          value={value}
          onChange={(e) => onValue(e.target.value)}
          placeholder="0"
          className={inputClass}
        />
      </Field>
    </div>
  );
}

/** Order-level discount on the items total — sits under the item list. */
export function OrderDiscountOnTotal({
  subtotal,
  discount,
  type,
  value,
  onType,
  onValue,
}: {
  subtotal: number;
  discount: number;
  type: ManualDiscountType;
  value: string;
  onType: (t: ManualDiscountType) => void;
  onValue: (v: string) => void;
}) {
  const after = Math.max(0, subtotal - discount);
  return (
    <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-slate-600">Items</span>
        <span className="text-slate-900 tabular-nums">₹{subtotal.toFixed(0)}</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-slate-600">Order discount</span>
        <div className="flex min-w-0 items-center gap-2">
          <select
            value={type}
            onChange={(e) => onType(e.target.value as ManualDiscountType)}
            aria-label="Discount type"
            className={cn(selectClass, "w-[7.25rem] py-1.5")}
          >
            <option value="FLAT">Flat (₹)</option>
            <option value="PERCENT">Percent (%)</option>
          </select>
          <input
            type="number"
            min={0}
            max={type === "PERCENT" ? 100 : undefined}
            step={type === "FLAT" ? "1" : "0.01"}
            value={value}
            onChange={(e) => onValue(e.target.value)}
            placeholder="0"
            aria-label={type === "FLAT" ? "Discount amount" : "Discount percent"}
            className={cn(inputClass, "w-24 py-1.5")}
          />
        </div>
      </div>
      {discount > 0 && (
        <>
          <div className="flex justify-between text-sm text-emerald-700">
            <span>{type === "PERCENT" && value ? `${value}% off` : "Discount"}</span>
            <span className="tabular-nums">−₹{discount.toFixed(0)}</span>
          </div>
          <div className="flex justify-between text-sm font-medium text-slate-900">
            <span>After discount</span>
            <span className="tabular-nums">₹{after.toFixed(0)}</span>
          </div>
        </>
      )}
      <p className="text-[11px] text-slate-500">Off the items, before delivery and GST.</p>
    </div>
  );
}
