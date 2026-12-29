import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";

export type OrdersPageTab = "kitchen" | "schedule" | "pan-india" | "all";
export type KitchenDay = "today" | "tomorrow";

const TABS: OrdersPageTab[] = ["kitchen", "schedule", "pan-india", "all"];
const DAYS: KitchenDay[] = ["today", "tomorrow"];
const STORAGE_KEY = "keyafe-orders-list";

type Stored = { tab?: OrdersPageTab; day?: KitchenDay };

export function parseOrdersTab(raw: string | null | undefined): OrdersPageTab | null {
  return raw && TABS.includes(raw as OrdersPageTab) ? (raw as OrdersPageTab) : null;
}

export function parseKitchenDay(raw: string | null | undefined): KitchenDay | null {
  return raw && DAYS.includes(raw as KitchenDay) ? (raw as KitchenDay) : null;
}

export function readOrdersListStored(): Stored {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Stored;
    return {
      tab: parseOrdersTab(parsed.tab) ?? undefined,
      day: parseKitchenDay(parsed.day) ?? undefined,
    };
  } catch {
    return {};
  }
}

export function writeOrdersListStored(patch: Stored) {
  const prev = readOrdersListStored();
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...prev, ...patch }));
}

/** Query string with kitchen/today omitted. */
export function ordersListSearch(tab: OrdersPageTab, day: KitchenDay): string {
  const p = new URLSearchParams();
  if (tab !== "kitchen") p.set("tab", tab);
  if (day !== "today") p.set("day", day);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function ordersListHref(): string {
  const stored = readOrdersListStored();
  return `/orders${ordersListSearch(stored.tab ?? "kitchen", stored.day ?? "today")}`;
}

export function useOrdersListNav() {
  const [params, setParams] = useSearchParams();
  const stored = readOrdersListStored();
  const urlTab = params.get("tab");
  const urlDay = params.get("day");
  const tab = parseOrdersTab(urlTab) ?? stored.tab ?? ("kitchen" satisfies OrdersPageTab);
  const day = parseKitchenDay(urlDay) ?? stored.day ?? ("today" satisfies KitchenDay);

  useEffect(() => {
    writeOrdersListStored({ tab, day });
    const desiredTab = tab === "kitchen" ? null : tab;
    const desiredDay = day === "today" ? null : day;
    if (urlTab === desiredTab && urlDay === desiredDay) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (desiredTab) next.set("tab", desiredTab);
        else next.delete("tab");
        if (desiredDay) next.set("day", desiredDay);
        else next.delete("day");
        return next;
      },
      { replace: true },
    );
  }, [tab, day, urlTab, urlDay, setParams]);

  const apply = (nextTab: OrdersPageTab, nextDay: KitchenDay) => {
    writeOrdersListStored({ tab: nextTab, day: nextDay });
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTab === "kitchen") next.delete("tab");
        else next.set("tab", nextTab);
        if (nextDay === "today") next.delete("day");
        else next.set("day", nextDay);
        return next;
      },
      { replace: true },
    );
  };

  return {
    tab,
    day,
    setTab: (next: OrdersPageTab) => apply(next, day),
    setDay: (next: KitchenDay) => apply(tab, next),
  };
}
