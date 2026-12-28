import type { OrderStepId } from "./orderFlow";

export type OrderStepRecapLine = {
  id: OrderStepId;
  label: string;
  value: string;
};

export type OrderStepRecapProps = {
  lines: readonly OrderStepRecapLine[];
  onEdit: (id: OrderStepId) => void;
  editLabel?: string;
  className?: string;
  lineClassName?: string;
  labelClassName?: string;
  valueClassName?: string;
  editClassName?: string;
};

/** Compact recap of completed steps. Each row jumps back to edit. */
export function OrderStepRecap({
  lines,
  onEdit,
  editLabel = "Edit",
  className,
  lineClassName,
  labelClassName,
  valueClassName,
  editClassName,
}: OrderStepRecapProps) {
  if (lines.length === 0) return null;
  return (
    <ul className={className}>
      {lines.map((line) => (
        <li key={line.id}>
          <button type="button" onClick={() => onEdit(line.id)} className={lineClassName}>
            <span className="min-w-0 text-left">
              <span className={labelClassName}>{line.label}</span>
              <span className={valueClassName}>{line.value}</span>
            </span>
            <span className={editClassName}>{editLabel}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
