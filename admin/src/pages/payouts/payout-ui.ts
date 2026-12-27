import type { PayoutOutlet } from "@/hooks/useAdminPayouts";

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
