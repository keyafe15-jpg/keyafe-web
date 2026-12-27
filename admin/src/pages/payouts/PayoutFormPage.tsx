import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import {
  Field,
  inputClass,
  selectClass,
  submitClass,
  textareaClass,
} from "@/components/form/Field";
import { toInputDate } from "@/lib/dateRange";
import { useStaffPermission } from "@/lib/permissions";
import {
  PAYOUT_PLATFORMS,
  useAdminPayout,
  useCreatePayout,
  usePayoutCompanies,
  useUpdatePayout,
  useVoidPayout,
  type PayoutPlatform,
} from "@/hooks/useAdminPayouts";
import { platformLabel } from "@/pages/payouts/payout-ui";

export function PayoutFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id;
  const existing = useAdminPayout(isNew ? undefined : id);

  if (!isNew && existing.isLoading) {
    return <p className="text-sm text-slate-500">Loading payout…</p>;
  }
  if (!isNew && existing.isError) {
    return <p className="text-sm text-red-700">Payout not found.</p>;
  }

  return (
    <PayoutForm
      key={existing.data?.id ?? "new"}
      payoutId={existing.data?.id}
      initial={
        existing.data
          ? {
              platform: existing.data.platform,
              payoutDate: existing.data.payoutDate,
              amount: String(existing.data.amount),
              companyName: existing.data.companyName,
              restaurantId: existing.data.restaurantId,
              periodFrom: existing.data.periodFrom ?? "",
              periodTo: existing.data.periodTo ?? "",
              notes: existing.data.notes ?? "",
              voidedAt: existing.data.voidedAt,
            }
          : {
              platform: "SWIGGY",
              payoutDate: toInputDate(new Date()),
              amount: "",
              companyName: "",
              restaurantId: "",
              periodFrom: "",
              periodTo: "",
              notes: "",
              voidedAt: null,
            }
      }
    />
  );
}

function PayoutForm({
  payoutId,
  initial,
}: {
  payoutId?: string;
  initial: {
    platform: PayoutPlatform;
    payoutDate: string;
    amount: string;
    companyName: string;
    restaurantId: string;
    periodFrom: string;
    periodTo: string;
    notes: string;
    voidedAt: string | null;
  };
}) {
  const navigate = useNavigate();
  const leaveAfterSave = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === "number" && idx > 0) navigate(-1);
    else navigate("/payouts");
  };
  const canWrite = useStaffPermission("expenses.write");
  const create = useCreatePayout();
  const update = useUpdatePayout();
  const voidPayout = useVoidPayout();
  const companies = usePayoutCompanies();
  const [platform, setPlatform] = useState<PayoutPlatform>(initial.platform);
  const [payoutDate, setPayoutDate] = useState(initial.payoutDate);
  const [amount, setAmount] = useState(initial.amount);
  const [companyName, setCompanyName] = useState(initial.companyName);
  const [restaurantId, setRestaurantId] = useState(initial.restaurantId);
  const [periodFrom, setPeriodFrom] = useState(initial.periodFrom);
  const [periodTo, setPeriodTo] = useState(initial.periodTo);
  const [notes, setNotes] = useState(initial.notes);
  const [error, setError] = useState<string | null>(null);
  const voided = Boolean(initial.voidedAt);
  const pending = create.isPending || update.isPending;
  const readOnly = !canWrite || voided;

  return (
    <div className="min-w-0">
      <Link
        to="/payouts"
        className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-brand-500"
      >
        <ArrowLeft className="h-3 w-3" /> All payouts
      </Link>
      <h1 className="mt-3 text-xl font-semibold text-slate-900 sm:text-2xl">
        {payoutId ? "Edit payout" : "Log a payout"}
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        Type the weekly settlement from Swiggy or Zomato. The amount is added to Total sales.
      </p>
      {voided && <p className="mt-1 text-sm text-slate-500">Voided — not in Total sales.</p>}

      <form
        className="mt-4 space-y-3 rounded-card border border-slate-200 bg-white p-3 sm:p-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          const n = Number(amount);
          if (!(n > 0)) {
            setError("Enter the payout amount.");
            return;
          }
          if (!companyName.trim()) {
            setError("Enter the cloud kitchen / company name.");
            return;
          }
          if (!restaurantId.trim()) {
            setError("Enter the restaurant ID.");
            return;
          }
          if ((periodFrom && !periodTo) || (periodTo && !periodFrom)) {
            setError("Add both week start and week end, or leave both blank.");
            return;
          }
          if (periodFrom && periodTo && periodFrom > periodTo) {
            setError("Week end must be on or after the start.");
            return;
          }
          const body = {
            platform,
            payoutDate,
            amount: n,
            companyName: companyName.trim(),
            restaurantId: restaurantId.trim(),
            periodFrom: periodFrom || null,
            periodTo: periodTo || null,
            notes: notes.trim() || null,
          };
          if (payoutId) {
            update.mutate(
              { id: payoutId, ...body },
              {
                onSuccess: leaveAfterSave,
                onError: (err) => setError(err instanceof Error ? err.message : "Could not save"),
              },
            );
          } else {
            create.mutate(body, {
              onSuccess: leaveAfterSave,
              onError: (err) => setError(err instanceof Error ? err.message : "Could not save"),
            });
          }
        }}
      >
        <fieldset disabled={readOnly} className="grid gap-3 sm:grid-cols-2">
          <Field label="Platform" required>
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as PayoutPlatform)}
              className={selectClass}
            >
              {PAYOUT_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {platformLabel(p)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Payout date" hint="The day the money landed" required>
            <input
              type="date"
              value={payoutDate}
              onChange={(e) => setPayoutDate(e.target.value)}
              className={inputClass}
              required
            />
          </Field>
          <Field label="Amount" required>
            <input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className={inputClass}
              required
            />
          </Field>
          <Field label="Company / cloud kitchen" required>
            <input
              list="payout-companies"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Keyafe"
              className={inputClass}
              required
            />
            <datalist id="payout-companies">
              {(companies.data?.items ?? []).map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </Field>
          <Field label="Restaurant ID" required>
            <input
              value={restaurantId}
              onChange={(e) => setRestaurantId(e.target.value)}
              placeholder="Outlet ID on Swiggy / Zomato"
              className={inputClass}
              required
            />
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:max-w-lg">
            <Field label="Week from" hint="Optional">
              <input
                type="date"
                value={periodFrom}
                onChange={(e) => setPeriodFrom(e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Week to">
              <input
                type="date"
                value={periodTo}
                onChange={(e) => setPeriodTo(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Notes" className="sm:col-span-2">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={textareaClass}
              placeholder="Optional"
            />
          </Field>
        </fieldset>

        {error && <p className="text-sm text-red-700">{error}</p>}

        {canWrite && !voided && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={pending} className={submitClass}>
              {pending ? "Saving…" : payoutId ? "Save payout" : "Log payout"}
            </button>
            {payoutId && (
              <button
                type="button"
                disabled={voidPayout.isPending}
                onClick={() => {
                  if (!window.confirm("Delete this payout? It will drop out of Total sales.")) {
                    return;
                  }
                  voidPayout.mutate(payoutId, {
                    onSuccess: leaveAfterSave,
                    onError: (err) =>
                      setError(err instanceof Error ? err.message : "Could not delete"),
                  });
                }}
                className="rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                Delete
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
