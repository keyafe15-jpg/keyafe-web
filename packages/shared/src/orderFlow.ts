export const ORDER_STEP_IDS = ["order", "when", "you", "address", "pay"] as const;

export type OrderStepId = (typeof ORDER_STEP_IDS)[number];

export type OrderFinishMode = "place" | "link";

export type OrderFulfillment = "DELIVERY" | "PICKUP";

export const ORDER_STEP_LABELS: Record<OrderStepId, string> = {
  order: "Your order",
  when: "When",
  you: "You",
  address: "Address",
  pay: "Pay",
};

/** Send-link skips contact, address, and payment collection. Pickup skips address. */
export function visibleOrderSteps(opts: {
  mode: OrderFinishMode;
  fulfillment: OrderFulfillment;
}): OrderStepId[] {
  if (opts.mode === "link") return ["order", "pay"];
  const steps: OrderStepId[] = ["order", "when", "you"];
  if (opts.fulfillment === "DELIVERY") steps.push("address");
  steps.push("pay");
  return steps;
}

export function orderStepLabel(
  id: OrderStepId,
  overrides?: Partial<Record<OrderStepId, string>>,
): string {
  return overrides?.[id] ?? ORDER_STEP_LABELS[id];
}

/** Steps already confirmed — shown as the recap above the current step. */
export function completedOrderSteps(
  steps: readonly OrderStepId[],
  current: OrderStepId,
): OrderStepId[] {
  const i = steps.indexOf(current);
  return i <= 0 ? [] : [...steps.slice(0, i)];
}

export function summarizeNamedQty(
  items: { name: string; qty: number }[],
  empty = "No items",
): string {
  const parts = items
    .map((it) => {
      const name = it.name.trim() || "Item";
      return it.qty > 1 ? `${name} × ${it.qty}` : name;
    })
    .filter(Boolean);
  if (parts.length === 0) return empty;
  if (parts.length <= 2) return parts.join(" · ");
  return `${parts.slice(0, 2).join(" · ")} · +${parts.length - 2} more`;
}
