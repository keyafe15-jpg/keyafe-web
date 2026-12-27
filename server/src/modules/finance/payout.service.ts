import type { PlatformPayout, PayoutOutlet, Prisma } from "@prisma/client";
import { prisma } from "../../config/db.js";
import { HttpError } from "../../utils/httpError.js";
import { dayToDate, type CalendarRange } from "../../lib/calendarDay.js";
import { dateKey, money } from "./books.shared.js";

const KNOWN_PLATFORMS: Record<string, string> = {
  swiggy: "Swiggy",
  zomato: "Zomato",
  ownly: "Ownly",
  other: "Other",
};

export const SUGGESTED_PLATFORMS = ["Swiggy", "Zomato", "Ownly"] as const;

export function canonicalPlatform(raw: string): string {
  const t = raw.trim().replace(/\s+/g, " ");
  if (!t) throw HttpError.badRequest("Platform is required");
  const known = KNOWN_PLATFORMS[t.toLowerCase()];
  if (known) return known;
  return t.replace(/\S+/g, (w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase());
}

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

export function serializeOutlet(row: PayoutOutlet) {
  return {
    id: row.id,
    platform: row.platform,
    companyName: row.companyName,
    restaurantId: row.restaurantId,
    label: row.label,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializePayout(row: PlatformPayout) {
  return {
    id: row.id,
    outletId: row.outletId,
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
  byPlatform: Record<string, number>;
};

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
  const byPlatform: Record<string, number> = {};
  for (const row of grouped) {
    byPlatform[row.platform] = money(row._sum.amount ?? 0);
  }
  return {
    sales: money(agg._sum.amount ?? 0),
    count: agg._count.id,
    byPlatform,
  };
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

export async function requireActiveOutlet(id: string) {
  const outlet = await prisma.payoutOutlet.findUnique({ where: { id } });
  if (!outlet || outlet.archivedAt) throw HttpError.badRequest("Pick a restaurant");
  return outlet;
}

export function snapshotFromOutlet(outlet: PayoutOutlet) {
  return {
    outletId: outlet.id,
    platform: outlet.platform,
    companyName: outlet.companyName,
    restaurantId: outlet.restaurantId,
  };
}

export async function listOutlets(includeArchived = false) {
  const items = await prisma.payoutOutlet.findMany({
    where: includeArchived ? {} : { archivedAt: null },
    orderBy: [{ platform: "asc" }, { companyName: "asc" }, { restaurantId: "asc" }],
  });
  const platforms = [...new Set([...SUGGESTED_PLATFORMS, ...items.map((o) => o.platform)])];
  return { items: items.map(serializeOutlet), platforms };
}
