import type { PlatformPayout, Prisma } from "@prisma/client";
import { prisma } from "../../config/db.js";
import { HttpError } from "../../utils/httpError.js";
import { dayToDate, type CalendarRange } from "../../lib/calendarDay.js";
import { dateKey, money } from "./books.shared.js";

export const PAYOUT_PLATFORMS = ["SWIGGY", "ZOMATO", "OTHER"] as const;
export type PayoutPlatform = (typeof PAYOUT_PLATFORMS)[number];

const nextDay = (day: Date) => {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + 1);
  return d;
};

function rangeWhere(range: CalendarRange): Prisma.PlatformPayoutWhereInput {
  return {
    payoutDate: {
      gte: dayToDate(range.from),
      lt: nextDay(dayToDate(range.to)),
    },
  };
}

export function serializePayout(row: PlatformPayout) {
  return {
    id: row.id,
    platform: row.platform,
    payoutDate: dateKey(row.payoutDate),
    amount: money(row.amount),
    companyName: row.companyName,
    restaurantId: row.restaurantId,
    periodFrom: row.periodFrom ? dateKey(row.periodFrom) : null,
    periodTo: row.periodTo ? dateKey(row.periodTo) : null,
    notes: row.notes,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type PayoutTotals = {
  sales: number;
  count: number;
  byPlatform: Record<PayoutPlatform, number>;
};

const emptyTotals = (): PayoutTotals => ({
  sales: 0,
  count: 0,
  byPlatform: { SWIGGY: 0, ZOMATO: 0, OTHER: 0 },
});

export async function getPlatformPayoutTotals(range?: CalendarRange): Promise<PayoutTotals> {
  const where: Prisma.PlatformPayoutWhereInput = {
    voidedAt: null,
    ...(range ? rangeWhere(range) : {}),
  };
  const [agg, grouped] = await Promise.all([
    prisma.platformPayout.aggregate({
      where,
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.platformPayout.groupBy({
      by: ["platform"],
      where,
      _sum: { amount: true },
    }),
  ]);
  const totals = emptyTotals();
  totals.sales = money(agg._sum.amount ?? 0);
  totals.count = agg._count.id;
  for (const row of grouped) {
    totals.byPlatform[row.platform] = money(row._sum.amount ?? 0);
  }
  return totals;
}

/** Shop-day buckets of payout amounts for the analytics chart. */
export async function payoutsByDay(from: Date, toExclusive: Date): Promise<Map<string, number>> {
  const rows = await prisma.platformPayout.findMany({
    where: { voidedAt: null, payoutDate: { gte: from, lt: toExclusive } },
    select: { payoutDate: true, amount: true },
  });
  const map = new Map<string, number>();
  for (const row of rows) {
    const key = dateKey(row.payoutDate);
    map.set(key, money((map.get(key) ?? 0) + Number(row.amount)));
  }
  return map;
}

export async function payoutSumBetween(from: Date, toExclusive: Date): Promise<number> {
  const agg = await prisma.platformPayout.aggregate({
    where: { voidedAt: null, payoutDate: { gte: from, lt: toExclusive } },
    _sum: { amount: true },
  });
  return money(agg._sum.amount ?? 0);
}

export async function getPayout(id: string) {
  const row = await prisma.platformPayout.findUnique({ where: { id } });
  if (!row) throw HttpError.notFound("Payout not found");
  return serializePayout(row);
}

export async function voidPayout(id: string) {
  const existing = await prisma.platformPayout.findUnique({ where: { id } });
  if (!existing) throw HttpError.notFound("Payout not found");
  if (existing.voidedAt) throw HttpError.badRequest("This payout is already voided");
  const row = await prisma.platformPayout.update({
    where: { id },
    data: { voidedAt: new Date() },
  });
  return serializePayout(row);
}
