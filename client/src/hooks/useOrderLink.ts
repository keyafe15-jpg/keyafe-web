import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Order } from "./useOrders";
import type { PaymentSession } from "./usePayments";

export type OrderLinkKind = "CUSTOM" | "CATALOG";
export type OrderLinkStatus = "OPEN" | "ORDERED" | "EXPIRED" | "CANCELLED";
export type OrderLinkItemTemplate = "CAKE" | "PIZZA" | "OTHER";

export interface PublicOrderLinkItem {
  id: string;
  kind: OrderLinkKind;
  /** Cake / pizza / other — extras and cake message only apply to cake. */
  template: OrderLinkItemTemplate;
  productId: string | null;
  productName: string;
  sizeLabel: string | null;
  sizeGrams: number | null;
  flavourId: string | null;
  flavourName: string | null;
  referenceImageUrl: string | null;
  referenceImageUrls: string[];
  messageHint: string | null;
  description: string | null;
  unitPrice: string;
  qty: number;
  /** Staff extras already on this line; customer can add or remove them. */
  addons: { id: string; name: string; group: string | null; priceDelta: number }[];
  /** Cake message staff typed, if any — extras stripped out. */
  cakeMessage: string | null;
  /** Null for custom items, which are always priced inclusive of GST. */
  product: { gstRate: string; priceIsGstInclusive: boolean } | null;
}

export interface PublicOrderLink {
  id: string;
  token: string;
  items: PublicOrderLinkItem[];
  customerName: string | null;
  customerPhone: string | null;
  suggestedDate: string | null;
  suggestedSlotKey: string | null;
  suggestedSlotLabel: string | null;
  status: OrderLinkStatus;
  expiresAt: string | null;
  discountType: "FLAT" | "PERCENT" | null;
  discountValue: string | null;
  /** When set, customer pays this delivery fee (not the pincode table rate). */
  deliveryFee: string | null;
  /** Customer pays delivery to the rider directly; not added to the total. */
  deliveryPaidToRider: boolean;
  /** Bakery allowed Cashfree for this link; otherwise pay on delivery / pickup only. */
  allowOnlinePayment: boolean;
  linkedOrder: { id: string; orderNumber: string } | null;
}

export function useOrderLink(token: string | undefined) {
  return useQuery<PublicOrderLink>({
    queryKey: ["order-link", token],
    queryFn: () => api.get<PublicOrderLink>(`/order-links/${token}`),
    enabled: !!token,
    staleTime: 5_000,
  });
}

export interface PlaceOrderLinkPayload {
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  // B2B billing — sent only when the customer asks for a GST invoice.
  customerCompanyName?: string | null;
  customerGstin?: string | null;
  fulfillment: "DELIVERY" | "PICKUP";
  deliveryAddress?: {
    line1: string;
    line2?: string | null;
    landmark?: string | null;
    mapSearchQuery: string;
    pincode: string;
    city?: string | null;
    area?: string | null;
    state?: string | null;
    stateCode?: string | null;
  } | null;
  recipientName?: string | null;
  deliveryPhone?: string | null;
  billingAddress?: PlaceOrderLinkPayload["deliveryAddress"];
  billingSameAsDelivery?: boolean;
  isSurpriseGift?: boolean;
  deliveryDate: string;
  deliverySlotKey: string;
  deliverySlotLabel: string;
  customerNotes?: string | null;
  itemChoices?: {
    itemId: string;
    messageOnCake?: string | null;
    addonIds: string[];
  }[];

  // How much is being paid now online. COD sends ADVANCE with advanceAmount: 0.
  paymentMode: "FULL" | "ADVANCE";
  advanceAmount?: number;
}

export type PlacedOrderLinkOrder = Order & { payment: PaymentSession | null };

export interface UsePlaceOrderLinkArgs {
  token: string;
}

export function usePlaceOrderLink({ token }: UsePlaceOrderLinkArgs) {
  return useMutation({
    mutationFn: (input: PlaceOrderLinkPayload) =>
      api.post<PlacedOrderLinkOrder>(`/order-links/${token}/place`, input),
  });
}
