import {
  CompactAddressFields as SharedCompactAddressFields,
  type CompactAddressFieldsProps,
} from "@keyafe/shared";

export const compactAddressInputClass =
  "h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20";

const adminAddressClasses = {
  inputClassName: compactAddressInputClass,
  errorInputClassName: "border-brand-400",
  labelClassName: "text-[11px] font-medium text-slate-500",
  errorLabelClassName: "text-brand-600",
  errorTextClassName: "mt-0.5 text-[11px] text-brand-600",
  requiredMarkClassName: "ml-0.5 text-brand-500",
  summaryClassName:
    "mt-2 flex w-full items-start justify-between gap-3 rounded-md border border-slate-200 bg-slate-50/80 px-2.5 py-2 text-left text-sm leading-snug text-slate-800",
  editClassName: "shrink-0 text-[11px] font-medium text-brand-700",
  addLinkClassName: "text-[11px] font-medium text-brand-700 hover:underline",
  doneClassName: "text-[11px] font-medium text-slate-500 hover:text-slate-700",
  hintClassName: "mt-1 text-[11px] text-slate-500",
  errorHintClassName: "mt-1 text-[11px] text-brand-700",
} satisfies Partial<CompactAddressFieldsProps>;

export function CompactAddressFields(
  props: Omit<CompactAddressFieldsProps, keyof typeof adminAddressClasses>,
) {
  return <SharedCompactAddressFields {...adminAddressClasses} {...props} />;
}
