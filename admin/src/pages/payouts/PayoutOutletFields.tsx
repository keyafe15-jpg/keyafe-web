import { Field, inputClass } from "@/components/form/Field";

export function PayoutOutletFields({
  listId,
  platforms,
  companies,
  platform,
  companyName,
  restaurantId,
  label,
  onPlatform,
  onCompanyName,
  onRestaurantId,
  onLabel,
}: {
  listId: string;
  platforms: string[];
  companies: string[];
  platform: string;
  companyName: string;
  restaurantId: string;
  label: string;
  onPlatform: (v: string) => void;
  onCompanyName: (v: string) => void;
  onRestaurantId: (v: string) => void;
  onLabel: (v: string) => void;
}) {
  return (
    <>
      <Field label="Platform" required hint="Swiggy, Zomato, Ownly, or type another">
        <input
          list={`${listId}-platforms`}
          value={platform}
          onChange={(e) => onPlatform(e.target.value)}
          placeholder="Swiggy"
          className={inputClass}
          required
        />
        <datalist id={`${listId}-platforms`}>
          {platforms.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </Field>
      <Field label="Company / cloud kitchen" required>
        <input
          list={`${listId}-companies`}
          value={companyName}
          onChange={(e) => onCompanyName(e.target.value)}
          placeholder="Keyafe"
          className={inputClass}
          required
        />
        <datalist id={`${listId}-companies`}>
          {companies.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </Field>
      <Field label="Restaurant ID" required hint="Stays the same week to week">
        <input
          value={restaurantId}
          onChange={(e) => onRestaurantId(e.target.value)}
          placeholder="Outlet ID on the app"
          className={inputClass}
          required
        />
      </Field>
      <Field label="Nickname" hint="Optional, for the dropdown">
        <input
          value={label}
          onChange={(e) => onLabel(e.target.value)}
          placeholder="Keyafe Salt Lake"
          className={inputClass}
        />
      </Field>
    </>
  );
}
