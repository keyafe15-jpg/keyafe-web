// Kept in sync with client/src/content/product.ts → PRODUCT_COPY.timeSlots.
export const TIME_SLOTS = [
  { key: "morning", label: "Morning · 9 AM – 12 PM" },
  { key: "afternoon", label: "Afternoon · 12 – 4 PM" },
  { key: "evening", label: "Evening · 4 – 8 PM" },
  { key: "late-evening", label: "Late Evening · 8 – 11 PM" },
  { key: "midnight", label: "Midnight · 11 PM – 11:59 PM" },
] as const;

export type TimeSlotKey = (typeof TIME_SLOTS)[number]["key"];

/** IST hour (0–23) → slot, or null before the 9 AM window. */
export function slotKeyForHour(hour: number): TimeSlotKey | null {
  if (hour >= 9 && hour < 12) return "morning";
  if (hour >= 12 && hour < 16) return "afternoon";
  if (hour >= 16 && hour < 20) return "evening";
  if (hour >= 20 && hour < 23) return "late-evening";
  if (hour >= 23) return "midnight";
  return null;
}

export function currentIstSlotKey(now = new Date()): TimeSlotKey | null {
  const hourPart = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hourCycle: "h23",
  })
    .formatToParts(now)
    .find((part) => part.type === "hour")?.value;
  const hour = Number(hourPart);
  if (!Number.isFinite(hour)) return null;
  return slotKeyForHour(hour % 24);
}

/**
 * Chronological position of a slot, for ordering within a single day.
 * Needed because slot keys sort alphabetically in SQL ("afternoon" before
 * "morning"), which is not the order cakes go out in. Same-day and any
 * unrecognised key sort last, since they have no fixed window.
 */
export function slotRank(key: string | null | undefined): number {
  if (!key) return TIME_SLOTS.length + 1;
  const index = TIME_SLOTS.findIndex((s) => s.key === key);
  return index === -1 ? TIME_SLOTS.length : index;
}
