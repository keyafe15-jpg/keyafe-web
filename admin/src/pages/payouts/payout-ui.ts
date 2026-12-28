import type { PayoutOutlet } from "@/hooks/useAdminPayouts";

export function parseMoneyInput(raw: string): number | null {
  const t = raw.trim().replace(/,/g, "").replace(/−/g, "-");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function parseOrderCountInput(raw: string): number | null {
  const n = parseMoneyInput(raw);
  if (n == null) return null;
  return Math.trunc(n);
}

/** B, C, D, E, G: a typed plus is a deduction. Keep an explicit minus. */
export function deductionLine(n: number): number {
  return n > 0 ? -n : n;
}

export function computePayoutFromLines(lines: {
  grossOrderValue: number | null;
  discountsPromotions: number | null;
  serviceFee: number | null;
  investmentGrowth: number | null;
  taxDeductions: number | null;
  refundsAdditions: number | null;
  penaltiesOther: number | null;
}): { netOrderValue: number; amount: number } | null {
  const filled = [
    lines.grossOrderValue,
    lines.discountsPromotions,
    lines.serviceFee,
    lines.investmentGrowth,
    lines.taxDeductions,
    lines.refundsAdditions,
    lines.penaltiesOther,
  ].some((n) => n != null);
  if (!filled) return null;
  const A = lines.grossOrderValue ?? 0;
  const B = deductionLine(lines.discountsPromotions ?? 0);
  const C = deductionLine(lines.serviceFee ?? 0);
  const D = deductionLine(lines.investmentGrowth ?? 0);
  const E = deductionLine(lines.taxDeductions ?? 0);
  const F = lines.refundsAdditions ?? 0;
  const G = deductionLine(lines.penaltiesOther ?? 0);
  const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  return {
    netOrderValue: round(A + B),
    amount: round(A + B + C + D + E + F + G),
  };
}

export function moneyField(n: number | null | undefined): string {
  return n == null ? "" : String(n);
}

const LEGACY_PLATFORM: Record<string, string> = {
  SWIGGY: "Swiggy",
  ZOMATO: "Zomato",
  OTHER: "Other",
};

export function platformLabel(platform: string) {
  return LEGACY_PLATFORM[platform] ?? platform;
}

export function outletOptionLabel(outlet: PayoutOutlet) {
  const name = outlet.label?.trim() || outlet.companyName;
  return `${outlet.platform} · ${name} (${outlet.restaurantId})`;
}

export function uniquePlatforms(...lists: Array<Iterable<string> | undefined>) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const raw of list) {
      const name = platformLabel(raw).trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}
