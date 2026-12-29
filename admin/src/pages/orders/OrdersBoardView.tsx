import { useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ClipboardList } from "lucide-react";
import { useAdminOrders, type AdminOrderListItem } from "@/hooks/useAdminOrders";
import { OrderBoardCard } from "@/pages/orders/OrderBoardCard";
import { KitchenQty } from "@/components/orders/KitchenQty";
import { summarizeKitchenItems } from "@/pages/orders/kitchenSummary";
import { useOrdersListNav } from "@/pages/orders/ordersListNav";
import { deliveryIso } from "@/pages/orders/order-ui";
import { useListSearch } from "@/store/listSearch";
import { currentIstSlotKey, slotRank, TIME_SLOTS } from "@/content/slots";
import { cn } from "@/lib/cn";

const BOARD_PAGE_SIZE = 100;
const EXCLUDE: ("DELIVERED" | "CANCELLED")[] = ["DELIVERED", "CANCELLED"];

function isReady(order: AdminOrderListItem) {
  return order.status === "READY" || order.status === "OUT_FOR_DELIVERY";
}

function earliestSlotRank(order: AdminOrderListItem) {
  return Math.min(...order.items.map((i) => slotRank(i.deliverySlotKey)), slotRank(null));
}

function sortBoardOrders(orders: AdminOrderListItem[]) {
  return [...orders].sort((a, b) => {
    const rank = earliestSlotRank(a) - earliestSlotRank(b);
    if (rank !== 0) return rank;
    return a.orderNumber.localeCompare(b.orderNumber);
  });
}

function BoardSection({
  title,
  subtitle,
  orders,
  isLoading,
  emptyMessage,
}: {
  title: string;
  subtitle: string;
  orders: AdminOrderListItem[];
  isLoading: boolean;
  emptyMessage: string;
}) {
  return (
    <section className="mb-8">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        <p className="text-sm text-slate-500">{subtitle}</p>
      </div>
      {isLoading && <p className="text-sm text-slate-500">Loading…</p>}
      {!isLoading && orders.length === 0 && (
        <div className="rounded-card border border-dashed border-slate-200 bg-slate-50/50 px-6 py-10 text-center text-sm text-slate-500">
          {emptyMessage}
        </div>
      )}
      {!isLoading && orders.length > 0 && <OrderGrid orders={orders} />}
    </section>
  );
}

function OrderGrid({ orders }: { orders: AdminOrderListItem[] }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {orders.map((o) => (
        <OrderBoardCard key={o.id} order={o} />
      ))}
    </div>
  );
}

function earliestSlotKey(order: AdminOrderListItem): string | null {
  let best: string | null = null;
  let bestRank = Infinity;
  for (const item of order.items) {
    const rank = slotRank(item.deliverySlotKey);
    if (rank < bestRank) {
      bestRank = rank;
      best = item.deliverySlotKey ?? null;
    }
  }
  return best;
}

function groupOrdersBySlot(orders: AdminOrderListItem[]) {
  const buckets = new Map<string, AdminOrderListItem[]>();
  for (const order of orders) {
    const key = earliestSlotKey(order) ?? "_none";
    const list = buckets.get(key);
    if (list) list.push(order);
    else buckets.set(key, [order]);
  }
  const keys = [...TIME_SLOTS.map((s) => s.key), "_none"];
  const groups: { key: string; title: string; hint: string; orders: AdminOrderListItem[] }[] = [];
  for (const key of keys) {
    const list = buckets.get(key);
    if (!list?.length) continue;
    if (key === "_none") {
      groups.push({ key, title: "No slot", hint: "Set a time on the order", orders: list });
      continue;
    }
    const slot = TIME_SLOTS.find((s) => s.key === key);
    const [title, hint] = (slot?.label ?? key).split(" · ");
    groups.push({ key, title: title ?? key, hint: hint ?? "", orders: list });
  }
  for (const [key, list] of buckets) {
    if (keys.includes(key as (typeof keys)[number])) continue;
    groups.push({ key, title: key, hint: "", orders: list });
  }
  return groups;
}

function SlotGroupedOrders({
  orders,
  highlightNow = false,
}: {
  orders: AdminOrderListItem[];
  highlightNow?: boolean;
}) {
  const groups = groupOrdersBySlot(orders);
  const nowKey = highlightNow ? currentIstSlotKey() : null;
  const fallbackKey =
    (nowKey && groups.some((g) => g.key === nowKey) ? nowKey : groups[0]?.key) ?? null;
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const activeKey =
    pickedKey && groups.some((g) => g.key === pickedKey) ? pickedKey : fallbackKey;

  if (groups.length === 0 || !activeKey) return null;

  const active = groups.find((g) => g.key === activeKey) ?? groups[0];
  const isNow = Boolean(nowKey && active.key === nowKey);

  return (
    <div>
      {groups.length > 1 && (
        <div
          role="tablist"
          aria-label="Delivery slot"
          className="mb-2 flex flex-wrap gap-1.5"
        >
          {groups.map((group) => {
            const selected = group.key === active.key;
            const now = Boolean(nowKey && group.key === nowKey);
            return (
              <button
                key={group.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setPickedKey(group.key)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                  selected && now && "bg-brand-500 text-white shadow-sm",
                  selected && !now && "bg-slate-900 text-white shadow-sm",
                  !selected && now && "bg-brand-50 text-brand-800 ring-1 ring-brand-500",
                  !selected && !now && "bg-slate-100 text-slate-600",
                )}
              >
                {group.title}
                <span
                  className={cn(
                    "tabular-nums rounded-full px-1.5 py-px text-[10px] font-bold",
                    selected ? "bg-white/20" : now ? "bg-brand-100 text-brand-800" : "bg-white text-slate-500",
                  )}
                >
                  {group.orders.length}
                </span>
                {now && <span className="text-[10px] font-bold tracking-wide uppercase">Now</span>}
              </button>
            );
          })}
        </div>
      )}

      <OrderCardCarousel
        key={active.key}
        orders={active.orders}
        hint={active.hint || active.title}
        highlight={isNow}
      />
    </div>
  );
}

function OrderCardCarousel({
  orders,
  hint,
  highlight,
}: {
  orders: AdminOrderListItem[];
  hint: string;
  highlight: boolean;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);

  const go = (next: number) => {
    const el = scrollerRef.current;
    const clamped = Math.max(0, Math.min(orders.length - 1, next));
    setIndex(clamped);
    const child = el?.children[clamped] as HTMLElement | undefined;
    if (!el || !child) return;
    el.scrollTo({ left: child.offsetLeft, behavior: "smooth" });
  };

  if (orders.length === 0) return null;

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <p
          className={cn(
            "min-w-0 flex-1 truncate text-xs font-medium",
            highlight ? "text-brand-700" : "text-slate-500",
          )}
        >
          {hint}
        </p>
        {orders.length > 1 && (
          <>
            <p className="text-[11px] font-medium text-slate-500 tabular-nums">
              {index + 1} / {orders.length}
            </p>
            <div className="flex gap-1">
              <button
                type="button"
                aria-label="Previous order"
                disabled={index === 0}
                onClick={() => go(index - 1)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-700 ring-1 ring-slate-200 disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="Next order"
                disabled={index >= orders.length - 1}
                onClick={() => go(index + 1)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-700 ring-1 ring-slate-200 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </>
        )}
      </div>
      <div
        ref={scrollerRef}
        onScroll={() => {
          const el = scrollerRef.current;
          if (!el) return;
          const child = el.children[0] as HTMLElement | undefined;
          const w = child?.getBoundingClientRect().width ?? 1;
          if (w <= 0) return;
          setIndex(Math.round(el.scrollLeft / w));
        }}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {orders.map((o) => (
          <div key={o.id} className="w-[88%] max-w-sm shrink-0 snap-start pr-3">
            <OrderBoardCard order={o} showSlot={false} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function OrdersBoardView() {
  const search = useListSearch((s) => s.query);
  const searching = search.trim().length > 0;
  const today = deliveryIso(0);
  const tomorrow = deliveryIso(1);
  const { day, setDay } = useOrdersListNav();

  const searchQuery = useAdminOrders({
    search: search || null,
    excludeStatuses: EXCLUDE,
    pageSize: BOARD_PAGE_SIZE,
    enabled: searching,
  });
  const todayQuery = useAdminOrders({
    deliveryFrom: today,
    deliveryTo: today,
    search: search || null,
    excludeStatuses: EXCLUDE,
    pageSize: BOARD_PAGE_SIZE,
    enabled: !searching,
  });
  const tomorrowQuery = useAdminOrders({
    deliveryFrom: tomorrow,
    deliveryTo: tomorrow,
    search: search || null,
    excludeStatuses: EXCLUDE,
    pageSize: BOARD_PAGE_SIZE,
    enabled: !searching,
  });

  const searchOrders = useMemo(
    () => sortBoardOrders(searchQuery.data?.items ?? []),
    [searchQuery.data?.items],
  );
  const todayOrders = useMemo(
    () => sortBoardOrders(todayQuery.data?.items ?? []),
    [todayQuery.data?.items],
  );
  const tomorrowOrders = useMemo(
    () => sortBoardOrders(tomorrowQuery.data?.items ?? []),
    [tomorrowQuery.data?.items],
  );

  if (searching) {
    return (
      <div>
        {searchQuery.isFetching && !searchQuery.isLoading && (
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-500">
            Updating results…
          </div>
        )}
        <BoardSection
          title="Search results"
          subtitle={`${searchOrders.length} active order${searchOrders.length === 1 ? "" : "s"} matching “${search.trim()}”`}
          orders={searchOrders}
          isLoading={searchQuery.isLoading}
          emptyMessage={`No active orders match “${search.trim()}”. Try All orders for full history.`}
        />
      </div>
    );
  }

  const isFetching = todayQuery.isFetching || tomorrowQuery.isFetching;
  const isLoading = todayQuery.isLoading || tomorrowQuery.isLoading;

  return (
    <div>
      {isFetching && !isLoading && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-500">
          Updating board…
        </div>
      )}

      <div
        role="tablist"
        aria-label="Delivery day"
        className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:inline-grid sm:min-w-96"
      >
        <DayTab
          label="Today"
          date={today}
          count={todayOrders.filter((o) => !isReady(o)).length}
          loading={todayQuery.isLoading}
          active={day === "today"}
          onClick={() => setDay("today")}
        />
        <DayTab
          label="Tomorrow"
          date={tomorrow}
          count={tomorrowOrders.filter((o) => !isReady(o)).length}
          loading={tomorrowQuery.isLoading}
          active={day === "tomorrow"}
          onClick={() => setDay("tomorrow")}
        />
      </div>

      {day === "today" ? (
        <DayBoard
          orders={todayOrders}
          isLoading={todayQuery.isLoading}
          toMakeHint="Make & dispatch today"
          emptyMessage="No active orders delivering today."
          highlightNow
        />
      ) : (
        <DayBoard
          orders={tomorrowOrders}
          isLoading={tomorrowQuery.isLoading}
          toMakeHint="Prep tonight / early morning"
          emptyMessage="Nothing scheduled for tomorrow yet."
        />
      )}
    </div>
  );
}

function DayBoard({
  orders,
  isLoading,
  toMakeHint,
  emptyMessage,
  highlightNow = false,
}: {
  orders: AdminOrderListItem[];
  isLoading: boolean;
  toMakeHint: string;
  emptyMessage: string;
  highlightNow?: boolean;
}) {
  if (isLoading) return <p className="text-sm text-slate-500">Loading…</p>;
  if (orders.length === 0) {
    return (
      <div className="rounded-card border border-dashed border-slate-200 bg-slate-50/50 px-6 py-10 text-center text-sm text-slate-500">
        {emptyMessage}
      </div>
    );
  }

  const toMake = orders.filter((o) => !isReady(o));
  const ready = orders.filter(isReady);
  const bakeList = summarizeKitchenItems(toMake);

  return (
    <>
      <section className="mb-8">
        <SectionHeading title="To make" count={toMake.length} hint={toMakeHint} />
        {bakeList.length > 0 && <KitchenToMakeSummary lines={bakeList} />}
        {toMake.length > 0 ? (
          <SlotGroupedOrders orders={toMake} highlightNow={highlightNow} />
        ) : (
          <div className="rounded-card border border-dashed border-emerald-200 bg-emerald-50/60 px-6 py-6 text-center text-sm font-medium text-emerald-700">
            All caught up. Every order is ready.
          </div>
        )}
      </section>

      {ready.length > 0 && (
        <section className="mb-8 border-t border-slate-200 pt-6">
          <SectionHeading
            title="Ready"
            count={ready.length}
            hint="Waiting for handover or out for delivery"
            tone="ready"
          />
          <SlotGroupedOrders orders={ready} highlightNow={highlightNow} />
        </section>
      )}
    </>
  );
}

function KitchenToMakeSummary({ lines }: { lines: ReturnType<typeof summarizeKitchenItems> }) {
  const [open, setOpen] = useState(false);
  const totalQty = lines.reduce((sum, line) => sum + line.qty, 0);
  const kinds = lines.length;

  return (
    <div className="border-brand-200/80 from-brand-50 mb-4 overflow-hidden rounded-2xl border bg-gradient-to-br via-white to-white shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white shadow-sm">
          <ClipboardList className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">Summary</p>
          <p className="text-[11px] text-slate-500">What to bake for these orders</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-lg bg-white/90 px-2 py-1 text-center ring-1 ring-brand-100">
            <span className="block text-base leading-none font-bold text-brand-700 tabular-nums">
              {totalQty}
            </span>
            <span className="text-[9px] font-semibold tracking-wide text-slate-500 uppercase">
              pcs
            </span>
          </span>
          <span className="rounded-lg bg-white/90 px-2 py-1 text-center ring-1 ring-slate-200">
            <span className="block text-base leading-none font-bold text-slate-800 tabular-nums">
              {kinds}
            </span>
            <span className="text-[9px] font-semibold tracking-wide text-slate-500 uppercase">
              kinds
            </span>
          </span>
        </div>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-slate-400 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <ul className="space-y-1.5 border-t border-brand-100 bg-white/70 px-3 py-2.5">
          {lines.map((line) => {
            const specs = [line.sizeLabel, line.flavourName].filter(Boolean).join(" · ");
            return (
              <li key={line.key} className="flex items-start gap-2">
                <KitchenQty qty={line.qty} className="pt-px" />
                <p className="min-w-0 text-sm leading-snug font-medium text-slate-900">
                  {line.productName}
                  {specs ? <span className="font-normal text-slate-500"> · {specs}</span> : null}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function SectionHeading({
  title,
  count,
  hint,
  tone = "default",
}: {
  title: string;
  count: number;
  hint: string;
  tone?: "default" | "ready";
}) {
  return (
    <div className="mb-3 flex items-baseline gap-2">
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
          tone === "ready" ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-700",
        )}
      >
        {count}
      </span>
      <span className="truncate text-xs text-slate-500">{hint}</span>
    </div>
  );
}

function DayTab({
  label,
  date,
  count,
  loading,
  active,
  onClick,
}: {
  label: string;
  date: string;
  count: number;
  loading: boolean;
  active: boolean;
  onClick: () => void;
}) {
  const [y, m, d] = date.split("-").map(Number);
  const dateLabel = new Date(y!, m! - 1, d!).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "flex items-center justify-center gap-2 rounded-lg px-3 py-2 transition",
        active ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
      )}
    >
      <span className="flex flex-col items-start leading-tight">
        <span className="text-sm font-semibold">{label}</span>
        <span className="text-[11px] text-slate-500">{dateLabel}</span>
      </span>
      <span
        title="Orders still to make"
        className={cn(
          "min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums",
          active ? "bg-brand-500 text-white" : "bg-slate-200 text-slate-700",
        )}
      >
        {loading ? "…" : count}
      </span>
    </button>
  );
}
