import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, Plus } from "lucide-react";
import { PaginationControls } from "@/components/ClientPagination";
import { DebouncedSearchInput } from "@/components/form/DebouncedSearchInput";
import { useListSearch } from "@/store/listSearch";
import { useStaffPermission } from "@/lib/permissions";
import { monthRange } from "@/lib/dateRange";
import { cn } from "@/lib/cn";
import { inputClass } from "@/components/form/Field";
import {
  SUGGESTED_PLATFORMS,
  useAdminPayouts,
  usePayoutCompanies,
  useVoidPayout,
} from "@/hooks/useAdminPayouts";
import { booksMoney, formatBooksDate, inr } from "@/pages/expenses/books-ui";
import { BooksDeleteButton } from "@/pages/expenses/BooksDeleteButton";
import { platformLabel, uniquePlatforms } from "@/pages/payouts/payout-ui";

const PAGE_SIZE = 20;

export function PayoutsListPage() {
  const [page, setPage] = useState(1);
  const [platform, setPlatform] = useState<string>("ALL");
  const [company, setCompany] = useState<string | null>(null);
  const month = monthRange(0);
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(month.to);
  const search = useListSearch((s) => s.query);
  const setSearch = useListSearch((s) => s.setQuery);
  const navigate = useNavigate();
  const canWrite = useStaffPermission("expenses.write");
  const voidPayout = useVoidPayout();
  const [error, setError] = useState<string | null>(null);
  const searching = search.length > 0;

  const { data, isLoading, isFetching } = useAdminPayouts({
    platform,
    company: searching ? null : company,
    from: searching ? null : from,
    to: searching ? null : to,
    search: search || null,
    page,
    pageSize: PAGE_SIZE,
  });
  const companies = usePayoutCompanies();
  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  const sum = data?.sum ?? 0;
  const chips = useMemo(
    () => uniquePlatforms(SUGGESTED_PLATFORMS, data?.platforms),
    [data?.platforms],
  );

  useEffect(() => {
    setPage(1);
  }, [search, platform, company, from, to]);

  const deleteRow = async (id: string) => {
    setError(null);
    try {
      await voidPayout.mutateAsync(id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not delete");
    }
  };

  return (
    <div className="min-w-0">
      <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-slate-900">Payouts</h1>
          <p className="mt-1 text-sm text-slate-500">
            Weekly settlements, typed in by hand. Counted in Total sales on the payout date.
            {searching
              ? ` · ${total} match${total === 1 ? "" : "es"} for “${search}”`
              : ` · ${total} in this range`}
            {data ? ` · ${booksMoney(sum)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/payouts/restaurants"
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-slate-300 sm:py-1.5"
          >
            Restaurants
          </Link>
          {canWrite && (
            <Link
              to="/payouts/new"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-500 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700 sm:w-auto sm:py-1.5"
            >
              <Plus className="h-4 w-4" /> Log payout
            </Link>
          )}
        </div>
      </div>

      <div className="mb-3">
        <DebouncedSearchInput
          placeholder="Search company, restaurant ID, or note…"
          onDebouncedChange={setSearch}
        />
      </div>

      <div className="mb-3 flex flex-wrap gap-1">
        {["ALL", ...chips].map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setPlatform(key)}
            className={cn(
              "rounded-md border px-2.5 py-1 text-xs font-medium transition",
              platform === key
                ? "bg-brand-50 border-brand-500 text-brand-700"
                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300",
            )}
          >
            {key === "ALL" ? "All" : platformLabel(key)}
          </button>
        ))}
      </div>

      {!searching && (companies.data?.items ?? []).length > 0 && (
        <div className="-mx-4 mb-3 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-4 pb-0.5 md:mx-0 md:flex-wrap md:overflow-visible md:px-0">
          {(companies.data?.items ?? []).map((name) => {
            const active = company === name;
            return (
              <button
                key={name}
                type="button"
                onClick={() => setCompany(active ? null : name)}
                className={cn(
                  "shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition",
                  active
                    ? "bg-brand-50 border-brand-500 text-brand-700"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300",
                )}
              >
                {name}
              </button>
            );
          })}
        </div>
      )}

      {error && <p className="mb-3 text-sm text-red-700">{error}</p>}

      {!searching && (
        <div className="mb-4 grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 sm:flex sm:flex-wrap">
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={cn(inputClass, "min-w-0 sm:w-auto")}
          />
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={cn(inputClass, "min-w-0 sm:w-auto")}
          />
        </div>
      )}

      <div className="overflow-clip rounded-card border border-slate-200 bg-white">
        {isLoading && <div className="p-8 text-center text-sm text-slate-500">Loading…</div>}
        {!isLoading && rows.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-500">
            {search
              ? `No payouts match “${search}”.`
              : "Nothing in this range. Log this week’s payout."}
          </div>
        )}
        {!isLoading && rows.length > 0 && (
          <>
            {isFetching && !isLoading && (
              <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-500">
                Updating results…
              </div>
            )}
            <table className="hidden w-full text-left text-sm md:table">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-2 font-medium">When</th>
                  <th className="px-4 py-2 font-medium">Platform</th>
                  <th className="px-4 py-2 font-medium">Company</th>
                  <th className="px-4 py-2 font-medium">Restaurant ID</th>
                  <th className="px-4 py-2 text-right font-medium">Amount</th>
                  {canWrite && <th className="w-10" />}
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className="cursor-pointer hover:bg-slate-50"
                    onClick={() => navigate(`/payouts/${row.id}`)}
                  >
                    <td className="px-4 py-3 whitespace-nowrap text-slate-700">
                      {formatBooksDate(row.payoutDate)}
                      {row.periodFrom && row.periodTo && (
                        <p className="text-xs text-slate-500">
                          {formatBooksDate(row.periodFrom)} – {formatBooksDate(row.periodTo)}
                        </p>
                      )}
                      {row.orderCount != null && (
                        <p className="text-xs text-slate-500">
                          {row.orderCount} order{row.orderCount === 1 ? "" : "s"}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{platformLabel(row.platform)}</td>
                    <td className="px-4 py-3 text-slate-900">{row.companyName}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {row.restaurantId}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900 tabular-nums">
                      {inr(row.amount)}
                    </td>
                    {canWrite && (
                      <td className="px-2 py-3" onClick={(e) => e.stopPropagation()}>
                        <BooksDeleteButton
                          confirm="Delete this payout? It will drop out of Total sales."
                          pending={voidPayout.isPending}
                          onDelete={() => deleteRow(row.id)}
                        />
                      </td>
                    )}
                    <td className="px-2 py-3 text-slate-400">
                      <ChevronRight className="h-4 w-4" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="divide-y divide-slate-100 md:hidden">
              {rows.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    className="flex w-full items-start gap-3 px-4 py-3 text-left"
                    onClick={() => navigate(`/payouts/${row.id}`)}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900">
                        {platformLabel(row.platform)} · {row.companyName}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {formatBooksDate(row.payoutDate)} · {row.restaurantId}
                        {row.orderCount != null
                          ? ` · ${row.orderCount} order${row.orderCount === 1 ? "" : "s"}`
                          : ""}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-medium text-slate-900 tabular-nums">
                      {inr(row.amount)}
                    </span>
                    {canWrite && (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                        }}
                      >
                        <BooksDeleteButton
                          confirm="Delete this payout? It will drop out of Total sales."
                          pending={voidPayout.isPending}
                          onDelete={() => deleteRow(row.id)}
                        />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
            <PaginationControls
              page={data?.page ?? 1}
              pageCount={data?.totalPages ?? 1}
              total={total}
              firstItem={data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0}
              lastItem={data ? Math.min(data.page * data.pageSize, data.total) : 0}
              onPageChange={setPage}
              noun="payouts"
              className="mx-3 mb-3 sm:mx-4 sm:mb-4"
            />
          </>
        )}
      </div>
    </div>
  );
}
