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
      className="mb-4 divide-y divide-cream-200 overflow-hidden rounded-card border border-cream-200 bg-white"
      lineClassName="flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left"
      labelClassName="mb-0.5 block text-[11px] font-medium tracking-wide text-ink-500 uppercase"
      valueClassName="block text-sm leading-snug text-ink-800"
      editClassName="shrink-0 pt-0.5 text-[11px] font-medium text-brand-700"
    />
  );
}
