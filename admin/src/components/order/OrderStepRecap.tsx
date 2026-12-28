import { OrderStepRecap as SharedOrderStepRecap, type OrderStepRecapProps } from "@keyafe/shared";

export function OrderStepRecap(
  props: Omit<
    OrderStepRecapProps,
    "className" | "lineClassName" | "labelClassName" | "valueClassName" | "editClassName"
  >,
) {
  return (
    <SharedOrderStepRecap
      {...props}
      className="mb-3 divide-y divide-slate-100 overflow-hidden rounded-card border border-slate-200 bg-white shadow-sm"
      lineClassName="flex w-full items-start justify-between gap-3 px-3 py-2 text-left"
      labelClassName="mb-0.5 block text-[11px] font-medium text-slate-500"
      valueClassName="block text-sm leading-snug text-slate-800"
      editClassName="shrink-0 pt-0.5 text-[11px] font-medium text-brand-700"
    />
  );
}
