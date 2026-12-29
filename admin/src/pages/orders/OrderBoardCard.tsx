import { Link } from "react-router-dom";
import { Truck, Store } from "lucide-react";
import { useUpdateOrder, type AdminOrderListItem } from "@/hooks/useAdminOrders";
import {
  AwaitingPaymentBadge,
  isAwaitingOnlinePayment,
  nextStatus,
  nextStatusLabel,
  orderContactPhone,
  orderPaymentLabel,
  StatusPill,
  SurpriseGiftBadge,
} from "@/pages/orders/order-ui";
import { BoardItemList, BoardMeta } from "@/pages/orders/OrderBoardBits";
import { cn } from "@/lib/cn";

interface OrderBoardCardProps {
  order: AdminOrderListItem;
  flow?: "kitchen" | "courier";
  /** Hide slot/date when the parent already groups by slot. */
  showSlot?: boolean;
}

export function OrderBoardCard({ order, flow = "kitchen", showSlot = true }: OrderBoardCardProps) {
  const update = useUpdateOrder();
  const advance = nextStatus(order.status);
  const canAdvance = advance && order.status !== "DELIVERED" && order.status !== "CANCELLED";

  const handleAdvance = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!advance || update.isPending) return;
    update.mutate({ id: order.id, status: advance });
  };

  const isCourier = flow === "courier" || order.isPanIndia;
  const contactPhone = orderContactPhone(order);
  const slotLine = order.earliestDelivery
    ? [
        order.earliestSlotLabel,
        new Date(order.earliestDelivery).toLocaleDateString("en-IN", {
          weekday: "short",
          day: "numeric",
          month: "short",
        }),
      ]
        .filter(Boolean)
        .join(" · ")
    : isCourier
      ? "Ships pan-India"
      : "Slot not set";
  const place = order.fulfillment === "PICKUP" ? "Pickup" : (order.city ?? order.area ?? null);

  return (
    <article className="hover:border-brand-200 relative flex flex-col rounded-card border border-slate-200 bg-white transition">
      <Link
        to={`/orders/${order.orderNumber}`}
        className="absolute inset-0 z-0 rounded-[inherit]"
        aria-label={`Open ${order.orderNumber}`}
      />
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <header className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {order.fulfillment === "DELIVERY" ? (
                <Truck className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
              ) : (
                <Store className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
              )}
              {showSlot && <p className="text-xs font-semibold text-slate-900">{slotLine}</p>}
              <StatusPill status={order.status} />
              {order.isSurpriseGift && <SurpriseGiftBadge compact />}
              {isAwaitingOnlinePayment(order) && <AwaitingPaymentBadge />}
            </div>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500">{order.orderNumber}</p>
          </div>
        </header>

        <BoardMeta
          name={order.customerCompanyName ?? order.customerName}
          phone={contactPhone}
          place={place}
        />

        <BoardItemList items={order.items} />
      </div>

      <div className="flex items-center gap-2 border-t border-slate-100 px-3 py-2">
        <p className="min-w-0 flex-1 truncate text-[11px] text-slate-500 tabular-nums">
          ₹{Number(order.total).toFixed(0)} · {orderPaymentLabel(order)}
        </p>
        {canAdvance && (
          <button
            type="button"
            onClick={handleAdvance}
            disabled={update.isPending}
            className={cn(
              "relative z-10 shrink-0 rounded-md px-2.5 py-1 text-[11px] font-semibold text-white transition",
              advance === "READY"
                ? "bg-emerald-500 hover:bg-emerald-600"
                : "bg-brand-500 hover:bg-brand-700",
              update.isPending && "opacity-50",
            )}
          >
            {update.isPending ? "Updating…" : nextStatusLabel(advance, flow)}
          </button>
        )}
      </div>
    </article>
  );
}
