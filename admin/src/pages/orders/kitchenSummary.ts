import type { AdminOrderListItem } from "@/hooks/useAdminOrders";
import { isExtraChargeItem } from "@/lib/extraCharge";

export type KitchenSummaryLine = {
  key: string;
  productName: string;
  sizeLabel: string | null;
  flavourName: string | null;
  qty: number;
};

function norm(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? "";
}

function groupKey(item: {
  productName: string;
  sizeLabel: string | null;
  flavourName: string | null;
}): string {
  return [norm(item.productName), norm(item.sizeLabel), norm(item.flavourName)].join("\0");
}

/** Roll up To make lines by product + size + flavour. */
export function summarizeKitchenItems(orders: AdminOrderListItem[]): KitchenSummaryLine[] {
  const byKey = new Map<string, KitchenSummaryLine>();
  for (const order of orders) {
    for (const item of order.items) {
      if (isExtraChargeItem(item)) continue;
      const qty = Number(item.qty) || 0;
      if (qty <= 0) continue;
      const key = groupKey(item);
      const existing = byKey.get(key);
      if (existing) {
        existing.qty += qty;
      } else {
        byKey.set(key, {
          key,
          productName: item.productName.trim(),
          sizeLabel: item.sizeLabel?.trim() || null,
          flavourName: item.flavourName?.trim() || null,
          qty,
        });
      }
    }
  }
  return [...byKey.values()].sort((a, b) => {
    if (b.qty !== a.qty) return b.qty - a.qty;
    return a.productName.localeCompare(b.productName);
  });
}
