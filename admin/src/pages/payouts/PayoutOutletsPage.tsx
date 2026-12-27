import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { submitClass } from "@/components/form/Field";
import { useStaffPermission } from "@/lib/permissions";
import {
  SUGGESTED_PLATFORMS,
  useArchiveOutlet,
  useCreateOutlet,
  usePayoutCompanies,
  usePayoutOutlets,
  useUpdateOutlet,
  type PayoutOutlet,
} from "@/hooks/useAdminPayouts";
import { PayoutOutletFields } from "@/pages/payouts/PayoutOutletFields";
import { uniquePlatforms } from "@/pages/payouts/payout-ui";
import { BooksDeleteButton } from "@/pages/expenses/BooksDeleteButton";

export function PayoutOutletsPage() {
  const canWrite = useStaffPermission("expenses.write");
  const outlets = usePayoutOutlets();
  const companies = usePayoutCompanies();
  const createOutlet = useCreateOutlet();
  const updateOutlet = useUpdateOutlet();
  const archiveOutlet = useArchiveOutlet();
  const items = outlets.data?.items ?? [];
  const platforms = uniquePlatforms(SUGGESTED_PLATFORMS, outlets.data?.platforms);
  const [platform, setPlatform] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [restaurantId, setRestaurantId] = useState("");
  const [label, setLabel] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const map = new Map<string, PayoutOutlet[]>();
    for (const row of items) {
      const list = map.get(row.platform) ?? [];
      list.push(row);
      map.set(row.platform, list);
    }
    return [...map.entries()];
  }, [items]);

  const resetForm = () => {
    setEditingId(null);
    setPlatform("");
    setCompanyName("");
    setRestaurantId("");
    setLabel("");
  };

  const fillRow = (row: PayoutOutlet) => {
    setEditingId(row.id);
    setPlatform(row.platform);
    setCompanyName(row.companyName);
    setRestaurantId(row.restaurantId);
    setLabel(row.label ?? "");
    setError(null);
  };

  const save = () => {
    setError(null);
    if (!platform.trim() || !companyName.trim() || !restaurantId.trim()) {
      setError("Fill platform, company, and restaurant ID.");
      return;
    }
    const body = {
      platform: platform.trim(),
      companyName: companyName.trim(),
      restaurantId: restaurantId.trim(),
      label: label.trim() || null,
    };
    if (editingId) {
      updateOutlet.mutate(
        { id: editingId, ...body },
        {
          onSuccess: resetForm,
          onError: (err) => setError(err instanceof Error ? err.message : "Could not save"),
        },
      );
    } else {
      createOutlet.mutate(body, {
        onSuccess: resetForm,
        onError: (err) => setError(err instanceof Error ? err.message : "Could not save"),
      });
    }
  };

  const pending = createOutlet.isPending || updateOutlet.isPending;

  return (
    <div className="min-w-0">
      <Link
        to="/payouts"
        className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-brand-500"
      >
        <ArrowLeft className="h-3 w-3" /> All payouts
      </Link>
      <h1 className="mt-3 text-xl font-semibold text-slate-900 sm:text-2xl">Restaurants</h1>
      <p className="mt-1 text-sm text-slate-500">
        Save each outlet ID once. Logging a payout is then a dropdown plus the amount.
      </p>

      {canWrite && (
        <form
          className="mt-4 space-y-3 rounded-card border border-slate-200 bg-white p-3 sm:p-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <p className="text-sm font-medium text-slate-900">
            {editingId ? "Edit restaurant" : "Add restaurant"}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <PayoutOutletFields
              listId="manage-outlet"
              platforms={platforms}
              companies={companies.data?.items ?? []}
              platform={platform}
              companyName={companyName}
              restaurantId={restaurantId}
              label={label}
              onPlatform={setPlatform}
              onCompanyName={setCompanyName}
              onRestaurantId={setRestaurantId}
              onLabel={setLabel}
            />
          </div>
          {error && <p className="text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={pending} className={submitClass}>
              {pending ? "Saving…" : editingId ? "Save restaurant" : "Add restaurant"}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}

      <div className="mt-4 overflow-clip rounded-card border border-slate-200 bg-white">
        {outlets.isLoading && (
          <div className="p-8 text-center text-sm text-slate-500">Loading…</div>
        )}
        {!outlets.isLoading && items.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-500">
            No restaurants yet. Add Swiggy, Zomato, Ownly — or any other platform.
          </div>
        )}
        {!outlets.isLoading && grouped.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {grouped.map(([name, rows]) => (
              <li key={name}>
                <p className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-medium tracking-wide text-slate-500 uppercase">
                  {name}
                </p>
                <ul className="divide-y divide-slate-100">
                  {rows.map((row) => (
                    <li key={row.id} className="flex items-start gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900">
                          {row.label?.trim() || row.companyName}
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-slate-500">
                          {row.restaurantId}
                          {row.label?.trim() ? ` · ${row.companyName}` : ""}
                        </p>
                      </div>
                      {canWrite && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => fillRow(row)}
                            className="rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Edit
                          </button>
                          <BooksDeleteButton
                            confirm="Archive this restaurant? Past payouts stay; it drops out of the dropdown."
                            pending={archiveOutlet.isPending}
                            onDelete={() =>
                              archiveOutlet.mutate(row.id, {
                                onError: (err) =>
                                  setError(
                                    err instanceof Error ? err.message : "Could not archive",
                                  ),
                              })
                            }
                          />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
