import { Link, Navigate } from "react-router-dom";
import { useAuth } from "@/store/auth";
import { useUserOrders } from "@/hooks/useOrders";
import { CancelOrderButton } from "@/components/order/CancelOrderButton";
import { DownloadInvoiceButton } from "@/components/order/DownloadInvoiceButton";
import { SurpriseGiftBadge } from "@/components/order/SurpriseGiftBadge";
import { LineExtras } from "@/components/order/LineExtras";
import { ItemQty } from "@/components/order/ItemQty";
import { listedItemImages, RefImageStrip } from "@/components/order/RefImageStrip";
import { customerOrderPayable } from "@/lib/customerTotal";
import { CopyOrderLinkButton } from "@/components/order/CopyOrderLinkButton";

export function MyOrdersPage() {
  const user = useAuth((s) => s.user);
  const { data: orders = [], isLoading, isError } = useUserOrders();

  if (!user) {
    return <Navigate to="/" replace />;
  }

  return (
    <section className="mx-auto max-w-5xl px-4 py-10">
      <div className="mb-8">
        <p className="text-xs font-medium tracking-[0.2em] text-brand-500 uppercase">Profile</p>
        <h1 className="mt-2 font-display text-3xl text-ink-900">My orders</h1>
      </div>

      {isLoading ? (
        <div className="rounded-card border border-cream-200 bg-white p-6 text-sm text-ink-500 shadow-sm">
          Loading your orders...
        </div>
      ) : isError ? (
        <div className="rounded-card border border-red-200 bg-red-50 p-6 text-sm text-red-700 shadow-sm">
          We couldn’t load your order history right now.
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-card border border-cream-200 bg-white p-6 text-sm text-ink-500 shadow-sm">
          You haven’t placed any orders yet.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div
              key={order.id}
              className="rounded-card border border-cream-200 bg-white p-5 shadow-sm"
            >
              <div className="mb-4 flex flex-col gap-3 border-b border-cream-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs font-medium tracking-[0.18em] text-ink-500 uppercase">
                    Order {order.orderNumber}
                  </p>
                  <p className="mt-1 text-sm text-ink-500">
                    {new Date(order.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {order.isSurpriseGift && <SurpriseGiftBadge compact />}
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-semibold tracking-wide uppercase ${
                      order.status === "CANCELLED"
                        ? "bg-red-50 text-red-700"
                        : "bg-brand-100 text-brand-700"
                    }`}
                  >
                    {order.status.replace(/_/g, " ")}
                  </span>
                  <Link
                    to={`/order/${order.id}/success`}
                    className="hover:text-brand-600 text-sm font-medium text-brand-500"
                  >
                    View details
                  </Link>
                  <CopyOrderLinkButton orderId={order.id} />
                </div>
              </div>

              <div className="space-y-3">
                {order.items.map((item) => (
                  <div key={item.id} className="flex items-start gap-3 text-sm">
                    <RefImageStrip urls={listedItemImages(item)} alt={item.productName} />

                    <div className="min-w-0 flex-1">
                      <p className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium text-ink-900">
                          {item.productName}
                        </span>
                        <ItemQty qty={item.qty} />
                      </p>
                      <p className="truncate text-xs text-ink-500">
                        {[item.sizeLabel, item.flavourName].filter(Boolean).join(" · ")}
                      </p>
                      <LineExtras
                        className="mt-1"
                        instructions={item.instructions}
                        messageOnCake={item.messageOnCake}
                      />
                    </div>

                    <span className="shrink-0 text-sm font-medium text-ink-900 tabular-nums">
                      ₹{Number(item.lineTotal).toFixed(0)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex flex-col gap-3 border-t border-cream-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center justify-between gap-4 text-sm sm:justify-start">
                  <span className="text-ink-500">Total</span>
                  <span className="font-medium text-ink-900 tabular-nums">
                    ₹{customerOrderPayable(order).toFixed(2)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <DownloadInvoiceButton order={order} />
                  <CancelOrderButton order={order} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
