import {
  CompactAddressFields as SharedCompactAddressFields,
  type CompactAddressFieldsProps,
} from "@keyafe/shared";

export const compactAddressInputClass =
  "h-10 w-full rounded-lg border border-cream-200 bg-white px-3 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20";

const storefrontAddressClasses = {
  inputClassName: compactAddressInputClass,
  errorInputClassName: "border-brand-400",
  labelClassName: "text-xs font-medium text-ink-700",
  errorLabelClassName: "text-brand-700",
  errorTextClassName: "mt-0.5 text-[11px] text-brand-700",
  requiredMarkClassName: "ml-0.5 text-brand-500",
  summaryClassName:
    "mt-2 flex w-full items-start justify-between gap-3 rounded-lg border border-cream-200 bg-cream-50 px-3 py-2 text-left text-sm leading-snug text-ink-800",
  editClassName: "shrink-0 text-[11px] font-medium text-brand-700",
  addLinkClassName: "text-[11px] font-medium text-brand-700 hover:underline",
  doneClassName: "text-[11px] font-medium text-ink-500 hover:text-ink-700",
  hintClassName: "mt-1 text-[11px] text-ink-500",
  errorHintClassName: "mt-1 text-[11px] text-brand-700",
} satisfies Partial<CompactAddressFieldsProps>;

export function CompactAddressFields(
  props: Omit<CompactAddressFieldsProps, keyof typeof storefrontAddressClasses>,
) {
  return <SharedCompactAddressFields {...storefrontAddressClasses} {...props} />;
}
