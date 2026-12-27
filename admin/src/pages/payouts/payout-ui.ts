import type { PayoutPlatform } from "@/hooks/useAdminPayouts";

export function platformLabel(platform: PayoutPlatform | string) {
  if (platform === "SWIGGY") return "Swiggy";
  if (platform === "ZOMATO") return "Zomato";
  if (platform === "OTHER") return "Other";
  return platform;
}
