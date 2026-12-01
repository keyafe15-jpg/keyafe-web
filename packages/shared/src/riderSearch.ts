/** Uber / Rapido search string. Falls back to the typed address when Places is down. */
export function riderSearchQuery(parts: {
  mapSearchQuery?: string | null;
  line1?: string | null;
  line2?: string | null;
  landmark?: string | null;
  city?: string | null;
  pincode?: string | null;
}): string {
  const typed = parts.mapSearchQuery?.trim() ?? "";
  if (typed.length >= 3) return typed.slice(0, 200);
  return [parts.line1, parts.line2, parts.landmark, parts.city, parts.pincode]
    .map((s) => (typeof s === "string" ? s.trim() : ""))
    .filter(Boolean)
    .join(", ")
    .slice(0, 200);
}
