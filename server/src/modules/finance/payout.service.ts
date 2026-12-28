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

function moneyOrNull(
  n: number | string | { toString(): string } | null | undefined,
): number | null {
  if (n == null) return null;
  return money(n);
}

export type PayoutStatementLines = {
  orderCount: number | null;
  grossOrderValue: number | null;
  discountsPromotions: number | null;
  serviceFee: number | null;
  investmentGrowth: number | null;
  taxDeductions: number | null;
  refundsAdditions: number | null;
  penaltiesOther: number | null;
};

/** B, C, D, E, G: a typed plus is a deduction. Keep an explicit minus. */
export function deductionLine(n: number): number {
  return n > 0 ? -n : n;
}

export function hasStatementLines(lines: Omit<PayoutStatementLines, "orderCount">): boolean {
  return [
    lines.grossOrderValue,
    lines.discountsPromotions,
    lines.serviceFee,
    lines.investmentGrowth,
    lines.taxDeductions,
    lines.refundsAdditions,
    lines.penaltiesOther,
  ].some((n) => n != null);
}

/** Net = A − B. Payout = A + B + C + D + E + F + G after deduction signs. */
export function computePayoutFromLines(lines: Omit<PayoutStatementLines, "orderCount">): {
  netOrderValue: number;
  amount: number;
} {
  const A = lines.grossOrderValue ?? 0;
  const B = deductionLine(lines.discountsPromotions ?? 0);
  const C = deductionLine(lines.serviceFee ?? 0);
  const D = deductionLine(lines.investmentGrowth ?? 0);
  const E = deductionLine(lines.taxDeductions ?? 0);
  const F = lines.refundsAdditions ?? 0;
  const G = deductionLine(lines.penaltiesOther ?? 0);
  return {
    netOrderValue: money(A + B),
    amount: money(A + B + C + D + E + F + G),
  };
}

export function resolvePayoutFigures(
  lines: PayoutStatementLines,
  typedAmount?: number,
): {
  amount: number;
  netOrderValue: number | null;
  orderCount: number | null;
  lines: Omit<PayoutStatementLines, "orderCount"> | null;
} {
  const amount = typedAmount ?? 0;
  if (!(amount > 0)) throw HttpError.badRequest("Enter the payout amount.");
  const orderCount = lines.orderCount;
  if (!hasStatementLines(lines) && orderCount == null) {
    return { amount: money(amount), netOrderValue: null, orderCount: null, lines: null };
  }
  const computed = hasStatementLines(lines) ? computePayoutFromLines(lines) : null;
  return {
    amount: money(amount),
    netOrderValue: computed?.netOrderValue ?? null,
    orderCount,
    lines: hasStatementLines(lines)
      ? {
          grossOrderValue: lines.grossOrderValue,
          discountsPromotions: lines.discountsPromotions,
          serviceFee: lines.serviceFee,
          investmentGrowth: lines.investmentGrowth,
          taxDeductions: lines.taxDeductions,
          refundsAdditions: lines.refundsAdditions,
          penaltiesOther: lines.penaltiesOther,
        }
      : null,
  };
}

export function serializePayout(row: PlatformPayout) {
  return {
    id: row.id,
    outletId: row.outletId,
    platform: row.platform,
    payoutDate: dateKey(row.payoutDate),
    amount: money(row.amount),
    orderCount: row.orderCount,
    grossOrderValue: moneyOrNull(row.grossOrderValue),
    discountsPromotions: moneyOrNull(row.discountsPromotions),
    netOrderValue: moneyOrNull(row.netOrderValue),
    serviceFee: moneyOrNull(row.serviceFee),
    investmentGrowth: moneyOrNull(row.investmentGrowth),
    taxDeductions: moneyOrNull(row.taxDeductions),
    refundsAdditions: moneyOrNull(row.refundsAdditions),
    penaltiesOther: moneyOrNull(row.penaltiesOther),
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
