import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface BusinessContact {
  supportPhone: string;
  /** Second number shown on the storefront. */
  altPhone: string | null;
  supportEmail: string;
  /** New-order and cancellation emails; null falls back to supportEmail. */
  orderNotificationEmail: string | null;
}

export function useBusinessContact() {
  return useQuery<BusinessContact>({
    queryKey: ["admin", "business", "contact"],
    queryFn: () => api.get<BusinessContact>("/admin/business/contact"),
    staleTime: 60_000,
  });
}

export function useUpdateBusinessContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: BusinessContact) =>
      api.patch<BusinessContact>("/admin/business/contact", input),
    onSuccess: (data) => {
      qc.setQueryData(["admin", "business", "contact"], data);
    },
  });
}

export type WhatsAppApiStatus = {
  configured: boolean;
  hasAuthKey: boolean;
  usingSeparateWhatsAppAuthKey: boolean;
  envNumber: string | null;
  numbersThisKeySees: { number: string; status?: string }[];
  keySeesEnvNumber: boolean;
};

export function useWhatsAppApiStatus() {
  return useQuery<WhatsAppApiStatus>({
    queryKey: ["admin", "business", "whatsapp-status"],
    queryFn: () => api.get<WhatsAppApiStatus>("/admin/business/whatsapp-status"),
    staleTime: 15_000,
  });
}

export type WhatsAppTestResult = {
  ok: true;
  to: string[];
  requestId: string | null;
  delivery: {
    status: string | null;
    failureReason: string | null;
    messageType: string | null;
    templateName: string | null;
  } | null;
};

export function useSendWhatsAppTest() {
  return useMutation({
    mutationFn: (phone?: string) =>
      api.post<WhatsAppTestResult>("/admin/business/whatsapp-test", phone ? { phone } : {}),
  });
}
