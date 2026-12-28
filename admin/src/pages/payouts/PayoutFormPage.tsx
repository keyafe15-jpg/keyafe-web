import { useEffect, useMemo, useState } from "react";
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
import { cn } from "@/lib/cn";
import { useStaffPermission } from "@/lib/permissions";
import { inr } from "@/pages/expenses/books-ui";
import {
  SUGGESTED_PLATFORMS,
  useAdminPayout,
  useCreateOutlet,
  useCreatePayout,
  usePayoutCompanies,
  usePayoutOutlets,
  useUpdatePayout,
  useVoidPayout,
} from "@/hooks/useAdminPayouts";
import { PayoutOutletFields } from "@/pages/payouts/PayoutOutletFields";
import {
  computePayoutFromLines,
  moneyField,
  outletOptionLabel,
  parseMoneyInput,
  parseOrderCountInput,
  uniquePlatforms,
} from "@/pages/payouts/payout-ui";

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
              outletId: existing.data.outletId ?? "",
              platform: existing.data.platform,
              restaurantId: existing.data.restaurantId,
              payoutDate: existing.data.payoutDate,
              amount: String(existing.data.amount),
              orderCount: existing.data.orderCount == null ? "" : String(existing.data.orderCount),
              grossOrderValue: moneyField(existing.data.grossOrderValue),
              discountsPromotions: moneyField(existing.data.discountsPromotions),
              serviceFee: moneyField(existing.data.serviceFee),
              investmentGrowth: moneyField(existing.data.investmentGrowth),
              taxDeductions: moneyField(existing.data.taxDeductions),
              refundsAdditions: moneyField(existing.data.refundsAdditions),
              penaltiesOther: moneyField(existing.data.penaltiesOther),
              periodFrom: existing.data.periodFrom ?? "",
              periodTo: existing.data.periodTo ?? "",
              notes: existing.data.notes ?? "",
              voidedAt: existing.data.voidedAt,
            }
          : {
              outletId: "",
              platform: "",
              restaurantId: "",
              payoutDate: toInputDate(new Date()),
              amount: "",
              orderCount: "",
              grossOrderValue: "",
              discountsPromotions: "",
              serviceFee: "",
              investmentGrowth: "",
              taxDeductions: "",
              refundsAdditions: "",
              penaltiesOther: "",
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
    outletId: string;
    platform: string;
    restaurantId: string;
    payoutDate: string;
    amount: string;
    orderCount: string;
    grossOrderValue: string;
    discountsPromotions: string;
    serviceFee: string;
    investmentGrowth: string;
    taxDeductions: string;
    refundsAdditions: string;
    penaltiesOther: string;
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
  const createOutlet = useCreateOutlet();
  const outlets = usePayoutOutlets();
  const companies = usePayoutCompanies();
  const items = outlets.data?.items ?? [];
  const matchedId = useMemo(() => {
    if (initial.outletId && items.some((o) => o.id === initial.outletId)) {
      return initial.outletId;
    }
    const match = items.find(
      (o) =>
        o.restaurantId === initial.restaurantId &&
        o.platform.toLowerCase() === initial.platform.toLowerCase(),
    );
    return match?.id ?? "";
  }, [initial.outletId, initial.platform, initial.restaurantId, items]);

  const [outletId, setOutletId] = useState("");
  const [payoutDate, setPayoutDate] = useState(initial.payoutDate);
  const [amount, setAmount] = useState(initial.amount);
  const [orderCount, setOrderCount] = useState(initial.orderCount);
  const [grossOrderValue, setGrossOrderValue] = useState(initial.grossOrderValue);
  const [discountsPromotions, setDiscountsPromotions] = useState(initial.discountsPromotions);
  const [serviceFee, setServiceFee] = useState(initial.serviceFee);
  const [investmentGrowth, setInvestmentGrowth] = useState(initial.investmentGrowth);
  const [taxDeductions, setTaxDeductions] = useState(initial.taxDeductions);
  const [refundsAdditions, setRefundsAdditions] = useState(initial.refundsAdditions);
  const [penaltiesOther, setPenaltiesOther] = useState(initial.penaltiesOther);
  const [periodFrom, setPeriodFrom] = useState(initial.periodFrom);
  const [periodTo, setPeriodTo] = useState(initial.periodTo);
  const [notes, setNotes] = useState(initial.notes);
  const [showStatement, setShowStatement] = useState(
    Boolean(
      initial.orderCount ||
      initial.grossOrderValue ||
      initial.discountsPromotions ||
      initial.serviceFee ||
      initial.investmentGrowth ||
      initial.taxDeductions ||
      initial.refundsAdditions ||
      initial.penaltiesOther,
    ),
  );
  const [adding, setAdding] = useState(false);
  const [ready, setReady] = useState(false);
  const [newPlatform, setNewPlatform] = useState("");
  const [newCompany, setNewCompany] = useState("");
  const [newRestaurantId, setNewRestaurantId] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const voided = Boolean(initial.voidedAt);
  const pending = create.isPending || update.isPending;
  const readOnly = !canWrite || voided;
  const platforms = uniquePlatforms(SUGGESTED_PLATFORMS, outlets.data?.platforms);
  const lines = {
    grossOrderValue: parseMoneyInput(grossOrderValue),
    discountsPromotions: parseMoneyInput(discountsPromotions),
    serviceFee: parseMoneyInput(serviceFee),
    investmentGrowth: parseMoneyInput(investmentGrowth),
    taxDeductions: parseMoneyInput(taxDeductions),
    refundsAdditions: parseMoneyInput(refundsAdditions),
    penaltiesOther: parseMoneyInput(penaltiesOther),
  };
  const computed = computePayoutFromLines(lines);

  useEffect(() => {
    if (ready || outlets.isLoading) return;
    setReady(true);
    if (matchedId) setOutletId(matchedId);
  }, [ready, outlets.isLoading, matchedId]);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof items>();
    for (const row of items) {
      const list = map.get(row.platform) ?? [];
      list.push(row);
      map.set(row.platform, list);
    }
    return [...map.entries()];
  }, [items]);

  const saveOutlet = () => {
    setError(null);
    if (!newPlatform.trim() || !newCompany.trim() || !newRestaurantId.trim()) {
      setError("Fill platform, company, and restaurant ID.");
      return;
    }
    createOutlet.mutate(
      {
        platform: newPlatform.trim(),
        companyName: newCompany.trim(),
        restaurantId: newRestaurantId.trim(),
        label: newLabel.trim() || null,
      },
      {
        onSuccess: (row) => {
          setOutletId(row.id);
          setAdding(false);
          setNewPlatform("");
          setNewCompany("");
          setNewRestaurantId("");
          setNewLabel("");
        },
        onError: (err) =>
          setError(err instanceof Error ? err.message : "Could not save restaurant"),
      },
    );
  };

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
        Amount is counted in Total sales on the payout date. A payout dated this month updates this
        month’s sales.
      </p>
      {voided && <p className="mt-1 text-sm text-slate-500">Voided — not in Total sales.</p>}

      <form
        className="mt-4 space-y-3 rounded-card border border-slate-200 bg-white p-3 sm:p-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          if (adding) {
            saveOutlet();
            return;
          }
          if (!outletId) {
            setError("Pick a restaurant, or add one first.");
            return;
          }
          if (!periodFrom || !periodTo) {
            setError("Add the week start and end dates.");
            return;
          }
          if (periodFrom > periodTo) {
            setError("Week end must be on or after the start.");
            return;
          }
          const payoutAmount = Number(amount);
          if (!(payoutAmount > 0)) {
            setError("Enter the payout amount.");
            return;
          }
          const body = {
            outletId,
            payoutDate,
            amount: payoutAmount,
            orderCount: parseOrderCountInput(orderCount),
            grossOrderValue: lines.grossOrderValue,
            discountsPromotions: lines.discountsPromotions,
            serviceFee: lines.serviceFee,
            investmentGrowth: lines.investmentGrowth,
            taxDeductions: lines.taxDeductions,
            refundsAdditions: lines.refundsAdditions,
            penaltiesOther: lines.penaltiesOther,
            periodFrom,
            periodTo,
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
          <Field
            label="Restaurant"
            required
            className="sm:col-span-2"
            hint={
              items.length === 0 ? "Save the restaurant ID once; it barely changes." : undefined
            }
          >
            <select
              value={outletId}
              onChange={(e) => {
                setOutletId(e.target.value);
                if (e.target.value) setAdding(false);
              }}
              className={selectClass}
              required={!adding}
            >
              <option value="">Pick a restaurant</option>
              {grouped.map(([platform, rows]) => (
                <optgroup key={platform} label={platform}>
                  {rows.map((row) => (
                    <option key={row.id} value={row.id}>
                      {outletOptionLabel(row)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
          {canWrite && !voided && (
            <div className="sm:col-span-2">
              {adding ? (
                <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                  <p className="text-xs font-medium tracking-wide text-slate-500 uppercase sm:col-span-2">
                    New restaurant
                  </p>
                  <PayoutOutletFields
                    listId="payout-new-outlet"
                    platforms={platforms}
                    companies={companies.data?.items ?? []}
                    platform={newPlatform}
                    companyName={newCompany}
                    restaurantId={newRestaurantId}
                    label={newLabel}
                    onPlatform={setNewPlatform}
                    onCompanyName={setNewCompany}
                    onRestaurantId={setNewRestaurantId}
                    onLabel={setNewLabel}
                  />
                  <div className="flex flex-wrap gap-2 sm:col-span-2">
                    <button type="submit" disabled={createOutlet.isPending} className={submitClass}>
                      {createOutlet.isPending ? "Saving…" : "Save restaurant"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdding(false)}
                      className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-white"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="text-sm font-medium text-brand-600 hover:text-brand-700"
                >
                  Add restaurant
                </button>
              )}
            </div>
          )}
          <Field
            label="Payout date"
            hint="The day the money landed — that month’s Total sales"
            required
          >
            <input
              type="date"
              value={payoutDate}
              onChange={(e) => setPayoutDate(e.target.value)}
              className={inputClass}
              required={!adding}
            />
          </Field>
          <Field label="Payout amount" required>
            <input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className={inputClass}
              required={!adding}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:max-w-lg">
            <Field label="Week from" required>
              <input
                type="date"
                value={periodFrom}
                onChange={(e) => setPeriodFrom(e.target.value)}
                className={inputClass}
                required={!adding}
              />
            </Field>
            <Field label="Week to" required>
              <input
                type="date"
                value={periodTo}
                onChange={(e) => setPeriodTo(e.target.value)}
                className={inputClass}
                required={!adding}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            {showStatement ? (
              <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                <div className="flex items-start justify-between gap-2 sm:col-span-2">
                  <div>
                    <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                      Weekly statement
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Optional. B, C, D, E, G: minus or plain, both are deductions. F: minus
                      refunds, plus additions. Net is A − B.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowStatement(false)}
                    className="shrink-0 text-xs font-medium text-slate-500 hover:text-slate-700"
                  >
                    Hide
                  </button>
                </div>
                <Field label="Number of orders">
                  <input
                    inputMode="numeric"
                    value={orderCount}
                    onChange={(e) => setOrderCount(e.target.value)}
                    placeholder="0"
                    className={inputClass}
                  />
                </Field>
                <Field label="Gross order value (A)">
                  <input
                    inputMode="decimal"
                    value={grossOrderValue}
                    onChange={(e) => setGrossOrderValue(e.target.value)}
                    placeholder="0"
                    className={inputClass}
                  />
                </Field>
                <Field label="Discounts and promotions (B)">
                  <input
                    inputMode="decimal"
                    value={discountsPromotions}
                    onChange={(e) => setDiscountsPromotions(e.target.value)}
                    placeholder="0"
                    className={inputClass}
                  />
                </Field>
                <Field label="Net order value (A − B)" hint="Calculated">
                  <input
                    readOnly
                    value={computed ? String(computed.netOrderValue) : ""}
                    placeholder="—"
                    className={cn(inputClass, "bg-white text-slate-800")}
                  />
                </Field>
                <Field label="Service fee (C)">
                  <input
                    inputMode="decimal"
                    value={serviceFee}
                    onChange={(e) => setServiceFee(e.target.value)}
                    placeholder="0"
                    className={inputClass}
                  />
                </Field>
                <Field label="Investment and growth (D)">
                  <input
                    inputMode="decimal"
                    value={investmentGrowth}
                    onChange={(e) => setInvestmentGrowth(e.target.value)}
                    placeholder="0"
                    className={inputClass}
                  />
                </Field>
                <Field label="Tax deductions (E)">
                  <input
                    inputMode="decimal"
                    value={taxDeductions}
                    onChange={(e) => setTaxDeductions(e.target.value)}
                    placeholder="0"
                    className={inputClass}
                  />
                </Field>
                <Field label="Refunds & additions (F)" hint="Minus refunds, plus additions">
                  <input
                    inputMode="decimal"
                    value={refundsAdditions}
                    onChange={(e) => setRefundsAdditions(e.target.value)}
                    placeholder="0"
                    className={inputClass}
                  />
                </Field>
                <Field label="Penalties and other deductions (G)">
                  <input
                    inputMode="decimal"
                    value={penaltiesOther}
                    onChange={(e) => setPenaltiesOther(e.target.value)}
                    placeholder="0"
                    className={inputClass}
                  />
                </Field>
                {computed ? (
                  <p className="text-xs text-slate-500 sm:col-span-2">
                    Statement totals to {inr(computed.amount)}
                    {Number(amount) !== computed.amount ? (
                      <>
                        {" "}
                        ·{" "}
                        <button
                          type="button"
                          onClick={() => setAmount(String(computed.amount))}
                          className="font-medium text-brand-600 hover:text-brand-700"
                        >
                          Use as payout amount
                        </button>
                      </>
                    ) : null}
                  </p>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowStatement(true)}
                className="text-sm font-medium text-brand-600 hover:text-brand-700"
              >
                Add weekly statement
              </button>
            )}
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

        {canWrite && !voided && !adding && (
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
