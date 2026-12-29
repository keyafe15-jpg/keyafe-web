import { KitchenQty } from "@/components/orders/KitchenQty";
import { LineExtras } from "@/components/orders/LineExtras";
import { isZeroExtraCharge } from "@/lib/extraCharge";

export type BoardLineItem = {
  id: string;
  qty: number;
  productName: string;
  sizeLabel?: string | null;
  flavourName?: string | null;
  description?: string | null;
  instructions?: string | null;
  messageOnCake?: string | null;
};

export function BoardMeta({
  name,
  phone,
  place,
}: {
  name: string;
  phone?: string | null;
  place?: string | null;
}) {
  return (
    <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-xs text-slate-600">
      <span className="font-medium text-slate-800">{name}</span>
      {phone && (
        <a
          href={`tel:${phone}`}
          className="relative z-10 font-medium text-brand-700 tabular-nums hover:underline"
          onClick={(e) => e.stopPropagation()}
        >
          {phone}
        </a>
      )}
      {place && <span className="text-slate-500">· {place}</span>}
    </p>
  );
}

export function BoardItemList({ items }: { items: BoardLineItem[] }) {
  const visible = items.filter((item) => !isZeroExtraCharge(item));
  return (
    <ul className="space-y-1.5">
      {visible.map((item) => {
        const specs = [item.sizeLabel, item.flavourName].filter(Boolean).join(" · ");
        return (
          <li key={item.id} className="flex items-start gap-2">
            <KitchenQty qty={item.qty} className="pt-px" />
            <div className="min-w-0 flex-1">
              <p className="text-sm leading-snug font-semibold text-slate-900">
                {item.productName}
                {specs ? <span className="font-normal text-slate-500"> · {specs}</span> : null}
              </p>
              {item.description && (
                <p className="text-xs leading-snug whitespace-pre-line text-slate-600">
                  {item.description}
                </p>
              )}
              <LineExtras
                className="mt-0.5"
                compact
                instructions={item.instructions}
                messageOnCake={item.messageOnCake}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
