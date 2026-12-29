import { cn } from "@/lib/cn";

/** Large quantity so kitchen staff cannot skim past a 20 as a tiny ×20. */
export function KitchenQty({ qty, className }: { qty: number; className?: string }) {
  return (
    <span
      aria-label={`Quantity ${qty}`}
      className={cn(
        "w-10 shrink-0 text-center text-lg leading-none font-bold tabular-nums",
        qty > 1 ? "text-brand-700" : "text-slate-800",
        className,
      )}
    >
      {qty}×
    </span>
  );
}
