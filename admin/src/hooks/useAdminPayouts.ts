import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { BooksPage } from "@/hooks/useAdminBooks";

export const SUGGESTED_PLATFORMS = ["Swiggy", "Zomato", "Ownly"] as const;

export interface PayoutOutlet {
  id: string;
  platform: string;
  companyName: string;
  restaurantId: string;
  label: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminPayout {
  id: string;
  outletId: string | null;
  platform: string;
  payoutDate: string;
  amount: number;
  orderCount: number | null;
  grossOrderValue: number | null;
  discountsPromotions: number | null;
  netOrderValue: number | null;
  serviceFee: number | null;
  investmentGrowth: number | null;
  taxDeductions: number | null;
  refundsAdditions: number | null;
  penaltiesOther: number | null;
  companyName: string;
  restaurantId: string;
  periodFrom: string | null;
  periodTo: string | null;
  notes: string | null;
  voidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PayoutPayload {
  outletId: string;
  payoutDate: string;
  amount: number;
  periodFrom: string;
  periodTo: string;
  orderCount?: number | null;
  grossOrderValue?: number | null;
  discountsPromotions?: number | null;
  serviceFee?: number | null;
  investmentGrowth?: number | null;
  taxDeductions?: number | null;
  refundsAdditions?: number | null;
  penaltiesOther?: number | null;
  notes?: string | null;
}

export interface OutletPayload {
  platform: string;
  companyName: string;
  restaurantId: string;
  label?: string | null;
}

export interface PayoutTotals {
  sales: number;
  count: number;
  byPlatform: Record<string, number>;
}

function invalidatePayouts(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["admin", "payouts"] });
  void qc.invalidateQueries({ queryKey: ["admin", "orders"] });
}

export function useAdminPayouts(filter: {
  from?: string | null;
  to?: string | null;
  platform?: string | "ALL";
  company?: string | null;
  search?: string | null;
  page?: number;
  pageSize?: number;
}) {
  const page = filter.page ?? 1;
  const pageSize = filter.pageSize ?? 20;
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (filter.from) params.set("from", filter.from);
  if (filter.to) params.set("to", filter.to);
  if (filter.platform && filter.platform !== "ALL") params.set("platform", filter.platform);
  if (filter.company) params.set("company", filter.company);
  if (filter.search?.trim()) params.set("search", filter.search.trim());
  return useQuery<BooksPage<AdminPayout> & { sum: number; platforms: string[] }>({
    queryKey: ["admin", "payouts", filter],
    queryFn: () =>
      api.get<BooksPage<AdminPayout> & { sum: number; platforms: string[] }>(
        `/admin/payouts?${params}`,
      ),
    staleTime: 15_000,
  });
}

export function useAdminPayout(id: string | undefined) {
  return useQuery<AdminPayout>({
    queryKey: ["admin", "payouts", id],
    queryFn: () => api.get<AdminPayout>(`/admin/payouts/${id}`),
    enabled: Boolean(id),
  });
}

export function usePayoutOutlets(includeArchived = false) {
  const params = includeArchived ? "?includeArchived=1" : "";
  return useQuery<{ items: PayoutOutlet[]; platforms: string[] }>({
    queryKey: ["admin", "payouts", "outlets", includeArchived],
    queryFn: () =>
      api.get<{ items: PayoutOutlet[]; platforms: string[] }>(`/admin/payouts/outlets${params}`),
    staleTime: 30_000,
  });
}

export function usePayoutCompanies() {
  return useQuery<{ items: string[] }>({
    queryKey: ["admin", "payouts", "companies"],
    queryFn: () => api.get<{ items: string[] }>("/admin/payouts/companies"),
    staleTime: 60_000,
  });
}

export function useCreatePayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PayoutPayload) => api.post<AdminPayout>("/admin/payouts", input),
    onSuccess: () => invalidatePayouts(qc),
  });
}

export function useUpdatePayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: PayoutPayload & { id: string }) =>
      api.patch<AdminPayout>(`/admin/payouts/${id}`, body),
    onSuccess: () => invalidatePayouts(qc),
  });
}

export function useVoidPayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<AdminPayout>(`/admin/payouts/${id}/void`, {}),
    onSuccess: () => invalidatePayouts(qc),
  });
}

export function useCreateOutlet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OutletPayload) => api.post<PayoutOutlet>("/admin/payouts/outlets", input),
    onSuccess: () => invalidatePayouts(qc),
  });
}

export function useUpdateOutlet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: OutletPayload & { id: string }) =>
      api.patch<PayoutOutlet>(`/admin/payouts/outlets/${id}`, body),
    onSuccess: () => invalidatePayouts(qc),
  });
}

export function useArchiveOutlet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<PayoutOutlet>(`/admin/payouts/outlets/${id}/archive`, {}),
    onSuccess: () => invalidatePayouts(qc),
  });
}
