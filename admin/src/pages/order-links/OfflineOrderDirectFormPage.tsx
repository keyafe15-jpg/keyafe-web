import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  HandCoins,
  Hourglass,
  Link2,
  Store,
  Truck,
  Wallet,
} from "lucide-react";
import { useCreateOfflineOrder } from "@/hooks/useOfflineOrders";
import { useCreateOrderLink, useOnlinePaymentAvailable } from "@/hooks/useAdminOrderLinks";
import { useCreateProduct } from "@/hooks/useAdminProducts";
import { OrderLinkCreatedView } from "@/pages/order-links/OrderLinkFormPage";
import { orderLinkUrl } from "@/lib/storefront";
import { TIME_SLOTS } from "@/content/slots";
import { api } from "@/lib/api";
import { uploadImage } from "@/lib/uploads";
import { gstinIssue, normalizeGstin } from "@/lib/gstin";
import {
  Field,
  inputClass,
  selectClass,
  submitClass,
  textareaClass,
} from "@/components/form/Field";
import { OrderDiscountOnTotal } from "@/components/form/ManualDiscountFields";
import { DeliveryPaidToField } from "@/components/form/DeliveryPaidToField";
import { manualDiscountRupees, type ManualDiscountType } from "@/lib/manualDiscount";
import {
  OrderItemsEditor,
  resolveReferenceImageUrls,
  saveItemsToCatalog,
  toOfflineOrderItemPayload,
  toOrderLinkItemPayload,
  useOrderItemRefPreviews,
  useOrderItemsGstOnTop,
  useOrderItemsState,
  orderItemsIssue,
  wantsCatalogSave,
  type CatalogSaveEntry,
} from "@/components/order-items";
import { useFlavours } from "@/hooks/useFlavours";
import { useAdminToppings } from "@/hooks/useToppings";
import { useAdminAddons } from "@/hooks/useAddons";
import {
  CompactAddressFields,
  compactAddressInputClass,
} from "@/components/address/CompactAddressFields";
import type { ParsedPlace } from "@/components/address/AddressPlacesSearch";
import {
  addressSummary,
  completedOrderSteps,
  riderSearchQuery,
  summarizeNamedQty,
  useOrderSteps,
  type OrderStepId,
  type OrderStepRecapLine,
} from "@keyafe/shared";
import { OrderStepIconButton, OrderStepper } from "@/components/order/OrderStepper";
import { OrderStepRecap } from "@/components/order/OrderStepRecap";
import { CustomerLookupField } from "@/components/form/CustomerLookup";
import {
  emptyPaymentLine,
  PaymentLinesEditor,
  paymentLinesSum,
  type PaymentLineDraft,
} from "@/components/form/PaymentLinesEditor";
import type { OrderCustomerLookupAddress, OrderCustomerLookupHit } from "@/hooks/useAdminCustomers";
import type { DeliveryDistrict } from "@/hooks/useAdminDeliveryPincodes";
import { useStaffPermission } from "@/lib/permissions";
import { cn } from "@/lib/cn";
import {
  LINK_DRAFT_KEY,
  PLACE_DRAFT_KEY,
  clearDraft,
  linkDraftHasContent,
  placeDraftHasContent,
  readDraft,
  restoreItems,
  restorePaymentLines,
  serializeItems,
  serializePaymentLines,
  useDebouncedDraftSave,
  type LinkDraft,
  type OfflineFinish,
  type PlaceDraft,
} from "@/lib/offlineOrderDraft";

interface PincodeInfo {
  serviceable: boolean;
  city?: string | null;
  area?: string | null;
  state?: string | null;
  stateCode?: string | null;
  deliveryFee: number;
}

const DISTRICTS: { value: DeliveryDistrict; label: string }[] = [
  { value: "KOLKATA", label: "Kolkata" },
  { value: "HOWRAH", label: "Howrah" },
  { value: "HOOGHLY", label: "Hooghly" },
];

function guessDistrict(city: string): DeliveryDistrict {
  if (/howrah/i.test(city)) return "HOWRAH";
  if (/hooghly|hugli|serampore|chinsurah|chandannagar|uttarpara|rishra|konnagar|bandel/i.test(city))
    return "HOOGHLY";
  return "KOLKATA";
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-09-25" → "2026-09-24". */
function dayBefore(iso: string): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** "2026-09-25" → "25 Sep 2026". */
function formatDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]} ${y}`;
}

export function OfflineOrderDirectFormPage() {
  const navigate = useNavigate();
  const create = useCreateOfflineOrder();
  const createLink = useCreateOrderLink();
  const createProduct = useCreateProduct();
  const { data: flavours = [] } = useFlavours();
  const { data: allToppings = [] } = useAdminToppings();
  const { data: allAddons = [] } = useAdminAddons();
  const { data: onlinePaymentAvailable = false } = useOnlinePaymentAvailable();
  const [initialDraft] = useState<Partial<PlaceDraft> | null>(() => {
    const place = readDraft<PlaceDraft>(PLACE_DRAFT_KEY);
    if (place && placeDraftHasContent(place)) return place;
    const link = readDraft<LinkDraft>(LINK_DRAFT_KEY);
    if (link && linkDraftHasContent(link)) {
      clearDraft(LINK_DRAFT_KEY);
      return {
        finish: "link",
        items: link.items,
        customerName: link.customerName,
        customerPhone: link.customerPhone,
        adminNotes: link.adminNotes,
        expiresInDays: link.expiresInDays,
        discountType: link.discountType,
        discountValue: link.discountValue,
        deliveryFeeInput: link.deliveryFeeInput,
        deliveryPaidToRider: link.deliveryPaidToRider,
        allowOnlinePayment: link.allowOnlinePayment,
      };
    }
    return null;
  });
  const [finish, setFinish] = useState<OfflineFinish>(initialDraft?.finish ?? "place");
  const isLink = finish === "link";
  const [createdLink, setCreatedLink] = useState<{ token: string; url: string } | null>(null);
  const { items, patchItem, removeItem, addItem, setItems } = useOrderItemsState(
    "CUSTOM",
    initialDraft ? restoreItems(initialDraft.items) : undefined,
  );
  const [uploading, setUploading] = useState(false);
  const [addingProducts, setAddingProducts] = useState(false);

  const [customerName, setCustomerName] = useState(initialDraft?.customerName ?? "");
  const [customerPhone, setCustomerPhone] = useState(initialDraft?.customerPhone ?? "");
  const [customerEmail, setCustomerEmail] = useState(initialDraft?.customerEmail ?? "");
  const [showEmail, setShowEmail] = useState(Boolean(initialDraft?.customerEmail));
  const [recipientIsCustomer, setRecipientIsCustomer] = useState(
    initialDraft?.recipientIsCustomer ?? true,
  );
  const [recipientName, setRecipientName] = useState(initialDraft?.recipientName ?? "");
  const [deliveryPhone, setDeliveryPhone] = useState(initialDraft?.deliveryPhone ?? "");
  const [isSurpriseGift, setIsSurpriseGift] = useState(initialDraft?.isSurpriseGift ?? false);
  const [billingSameAsDelivery, setBillingSameAsDelivery] = useState(
    initialDraft?.billingSameAsDelivery ?? true,
  );
  const [billLine1, setBillLine1] = useState(initialDraft?.billLine1 ?? "");
  const [billLine2, setBillLine2] = useState(initialDraft?.billLine2 ?? "");
  const [billLandmark, setBillLandmark] = useState(initialDraft?.billLandmark ?? "");
  const [billMapSearchQuery, setBillMapSearchQuery] = useState(
    initialDraft?.billMapSearchQuery ?? "",
  );
  const [billPincode, setBillPincode] = useState(initialDraft?.billPincode ?? "");
  const [isBusinessOrder, setIsBusinessOrder] = useState(initialDraft?.isBusinessOrder ?? false);
  const [customerCompanyName, setCustomerCompanyName] = useState(
    initialDraft?.customerCompanyName ?? "",
  );
  const [customerGstin, setCustomerGstin] = useState(initialDraft?.customerGstin ?? "");

  const [fulfillment, setFulfillment] = useState<"DELIVERY" | "PICKUP">(
    initialDraft?.fulfillment ?? "DELIVERY",
  );
  const [line1, setLine1] = useState(initialDraft?.line1 ?? "");
  const [line2, setLine2] = useState(initialDraft?.line2 ?? "");
  const [landmark, setLandmark] = useState(initialDraft?.landmark ?? "");
  const [mapSearchQuery, setMapSearchQuery] = useState(initialDraft?.mapSearchQuery ?? "");
  const [pincode, setPincode] = useState(initialDraft?.pincode ?? "");
  const [pincodeInfo, setPincodeInfo] = useState<PincodeInfo | null>(
    initialDraft?.pincodeInfo ?? null,
  );
  const [pincodeError, setPincodeError] = useState<string | null>(null);
  const [pincodeChecking, setPincodeChecking] = useState(false);

  const [deliveryDate, setDeliveryDate] = useState(initialDraft?.deliveryDate ?? todayIso());
  const isPastOrder = !!deliveryDate && deliveryDate < todayIso();
  /** Backdated orders only. Follows the delivery date (day before) until staff pick one. */
  const [placedOnInput, setPlacedOnInput] = useState(initialDraft?.placedOnInput ?? "");
  const [placedOnTouched, setPlacedOnTouched] = useState(initialDraft?.placedOnTouched ?? false);
  const placedOn =
    placedOnTouched && placedOnInput && placedOnInput <= deliveryDate
      ? placedOnInput
      : dayBefore(deliveryDate);
  const [slotKey, setSlotKey] = useState<string>(initialDraft?.slotKey ?? TIME_SLOTS[0].key);

  const [customerNotes, setCustomerNotes] = useState(initialDraft?.customerNotes ?? "");
  const [adminNotes, setAdminNotes] = useState(initialDraft?.adminNotes ?? "");
  const [paymentPlan, setPaymentPlan] = useState<"FULL" | "ADVANCE" | "ON_DELIVERY">(
    initialDraft?.paymentPlan ?? "FULL",
  );
  const [paymentLines, setPaymentLines] = useState<PaymentLineDraft[]>(() =>
    initialDraft ? restorePaymentLines(initialDraft.paymentLines) : [emptyPaymentLine("cash")],
  );
  const [error, setError] = useState<string | null>(null);
  const [discountType, setDiscountType] = useState<ManualDiscountType>(
    initialDraft?.discountType ?? "FLAT",
  );
  const [discountValue, setDiscountValue] = useState(initialDraft?.discountValue ?? "");
  /** Editable delivery fee; last charged amount wins over the pincode table. */
  const [deliveryFeeInput, setDeliveryFeeInput] = useState(initialDraft?.deliveryFeeInput ?? "");
  const [deliveryPaidToRider, setDeliveryPaidToRider] = useState(
    initialDraft?.deliveryPaidToRider ?? true,
  );
  const skipTableFeeRef = useRef(false);
  const [lastChargedFee, setLastChargedFee] = useState<number | null>(
    initialDraft?.lastChargedFee ?? null,
  );
  /** Last address picked from the map search; only trusted while its pincode is still typed. */
  const [pickedPlace, setPickedPlace] = useState<ParsedPlace | null>(null);
  const [savedAddresses, setSavedAddresses] = useState<OrderCustomerLookupAddress[]>([]);
  const [pickedAddressId, setPickedAddressId] = useState("");
  const canSavePincode = useStaffPermission("delivery.write");
  const [savePincode, setSavePincode] = useState(initialDraft?.savePincode ?? true);
  const [zoneCity, setZoneCity] = useState(initialDraft?.zoneCity ?? "");
  const [zoneArea, setZoneArea] = useState(initialDraft?.zoneArea ?? "");
  const [zoneDistrict, setZoneDistrict] = useState<DeliveryDistrict>(
    initialDraft?.zoneDistrict ?? "KOLKATA",
  );
  const [expiresInDays, setExpiresInDays] = useState(initialDraft?.expiresInDays ?? "7");
  const [allowOnlinePayment, setAllowOnlinePayment] = useState(
    initialDraft?.allowOnlinePayment ?? false,
  );

  useOrderItemRefPreviews(items, setItems);

  const skipPincodeReset = useRef(Boolean(initialDraft?.pincodeInfo));
  useEffect(() => {
    if (skipPincodeReset.current) {
      skipPincodeReset.current = false;
      return;
    }
    setPincodeInfo(null);
    setPincodeError(null);
  }, [pincode]);

  const placeDraft = useMemo<PlaceDraft>(
    () => ({
      finish,
      items: serializeItems(items),
      customerName,
      customerPhone,
      customerEmail,
      recipientIsCustomer,
      recipientName,
      deliveryPhone,
      isSurpriseGift,
      billingSameAsDelivery,
      billLine1,
      billLine2,
      billLandmark,
      billMapSearchQuery,
      billPincode,
      isBusinessOrder,
      customerCompanyName,
      customerGstin,
      fulfillment,
      line1,
      line2,
      landmark,
      mapSearchQuery,
      pincode,
      pincodeInfo,
      deliveryDate,
      placedOnInput,
      placedOnTouched,
      slotKey,
      customerNotes,
      adminNotes,
      paymentPlan,
      paymentLines: serializePaymentLines(paymentLines),
      discountType,
      discountValue,
      deliveryFeeInput,
      deliveryPaidToRider,
      lastChargedFee,
      savePincode,
      zoneCity,
      zoneArea,
      zoneDistrict,
      expiresInDays,
      allowOnlinePayment,
    }),
    [
      finish,
      items,
      customerName,
      customerPhone,
      customerEmail,
      recipientIsCustomer,
      recipientName,
      deliveryPhone,
      isSurpriseGift,
      billingSameAsDelivery,
      billLine1,
      billLine2,
      billLandmark,
      billMapSearchQuery,
      billPincode,
      isBusinessOrder,
      customerCompanyName,
      customerGstin,
      fulfillment,
      line1,
      line2,
      landmark,
      mapSearchQuery,
      pincode,
      pincodeInfo,
      deliveryDate,
      placedOnInput,
      placedOnTouched,
      slotKey,
      customerNotes,
      adminNotes,
      paymentPlan,
      paymentLines,
      discountType,
      discountValue,
      deliveryFeeInput,
      deliveryPaidToRider,
      lastChargedFee,
      savePincode,
      zoneCity,
      zoneArea,
      zoneDistrict,
      expiresInDays,
      allowOnlinePayment,
    ],
  );
  useDebouncedDraftSave(PLACE_DRAFT_KEY, placeDraft, true, placeDraftHasContent(placeDraft));

  const hasOtherRecipient = fulfillment === "DELIVERY" && !recipientIsCustomer;

  const applyLookupAddress = (addr: OrderCustomerLookupAddress) => {
    setLine1(addr.line1);
    setLine2(addr.line2 ?? "");
    setLandmark(addr.landmark ?? "");
    setMapSearchQuery(addr.mapSearchQuery || addr.line1);
    setPincode(addr.pincode);
    setPickedPlace(null);
    setPickedAddressId(addr.id);
    if (addr.deliveryFee != null) {
      setDeliveryFeeInput(String(Number(addr.deliveryFee)));
      setDeliveryPaidToRider(addr.deliveryPaidToRider ?? false);
      skipTableFeeRef.current = true;
      setLastChargedFee(Number(addr.deliveryFee));
    } else {
      skipTableFeeRef.current = false;
      setLastChargedFee(null);
    }
    if (!recipientIsCustomer) return;
    if (addr.recipientName) setRecipientName(addr.recipientName);
    if (addr.phone) setDeliveryPhone(addr.phone);
  };

  const applyCustomerHit = (hit: OrderCustomerLookupHit) => {
    setCustomerName(hit.name);
    setCustomerPhone(hit.phone);
    setCustomerEmail(hit.email ?? "");
    if (hit.gstin) {
      setIsBusinessOrder(true);
      setCustomerGstin(hit.gstin);
      setCustomerCompanyName(hit.companyName ?? "");
    }
    setSavedAddresses(hit.addresses);
    if (hit.addresses.length === 1) {
      applyLookupAddress(hit.addresses[0]!);
    } else if (hit.addresses.length > 1) {
      setPickedAddressId("");
    } else {
      setPickedAddressId("");
    }
  };

  useEffect(() => {
    if (!hasOtherRecipient) setIsSurpriseGift(false);
  }, [hasOtherRecipient]);

  useEffect(() => {
    if (isLink || fulfillment !== "DELIVERY") return;
    if (!/^\d{6}$/.test(pincode)) return;
    let cancelled = false;
    setPincodeChecking(true);
    api
      .get<PincodeInfo>(`/delivery/check-pincode/${pincode}`)
      .then((info) => {
        if (cancelled) return;
        setPincodeError(null);
        setPincodeInfo(info);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPincodeError(err instanceof Error ? err.message : "Check failed");
        setPincodeInfo({ serviceable: false, deliveryFee: 0 });
      })
      .finally(() => {
        if (!cancelled) setPincodeChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pincode, fulfillment, isLink]);

  useEffect(() => {
    if (isLink) return;
    if (fulfillment === "PICKUP") {
      setDeliveryFeeInput("");
      return;
    }
    if (skipTableFeeRef.current) return;
    if (pincodeInfo?.serviceable) {
      setDeliveryFeeInput(String(Number(pincodeInfo.deliveryFee)));
    } else {
      setDeliveryFeeInput("");
    }
  }, [fulfillment, pincodeInfo, isLink]);

  const place = pickedPlace?.pincode === pincode ? pickedPlace : null;
  /** Checked and not in the delivery table: staff set the charge themselves. */
  const unlistedPincode =
    fulfillment === "DELIVERY" &&
    !pincodeChecking &&
    /^\d{6}$/.test(pincode) &&
    pincodeInfo != null &&
    pincodeInfo.serviceable !== true;
  const deliveryPriced =
    fulfillment === "DELIVERY" && (pincodeInfo?.serviceable || unlistedPincode);

  useEffect(() => {
    if (!unlistedPincode) return;
    const city = place?.city?.trim() || "";
    setZoneCity((prev) => prev.trim() || city || "Kolkata");
    if (city) setZoneDistrict(guessDistrict(city));
  }, [unlistedPincode, place]);

  const deliveryFee =
    fulfillment === "DELIVERY" && deliveryFeeInput.trim() !== ""
      ? Math.max(0, Number(deliveryFeeInput) || 0)
      : 0;

  const subtotal = useMemo(
    () => items.reduce((sum, it) => sum + Number(it.unitPrice || 0) * Number(it.qty || 0), 0),
    [items],
  );
  const discount = useMemo(
    () => manualDiscountRupees(subtotal, discountType, discountValue),
    [subtotal, discountType, discountValue],
  );
  const gstOnTop = useOrderItemsGstOnTop(items, discount);
  const chargedDelivery = deliveryPaidToRider ? 0 : deliveryFee;
  const grandTotal = subtotal - discount + chargedDelivery + gstOnTop;

  const collectedNow = useMemo(() => {
    if (paymentPlan === "ON_DELIVERY") return 0;
    const typed = paymentLinesSum(paymentLines);
    if (
      paymentPlan === "FULL" &&
      paymentLines.length === 1 &&
      paymentLines[0]?.amount.trim() === ""
    ) {
      return grandTotal;
    }
    return typed;
  }, [paymentPlan, paymentLines, grandTotal]);
  const amountsClose = (a: number, b: number) => Math.abs(a - b) < 0.05;
  const advanceValid =
    paymentPlan === "ON_DELIVERY" ||
    (paymentPlan === "FULL"
      ? collectedNow > 0 && amountsClose(collectedNow, grandTotal)
      : collectedNow > 0 && collectedNow <= grandTotal + 0.001);
  const pendingAmount =
    paymentPlan === "FULL"
      ? 0
      : paymentPlan === "ON_DELIVERY"
        ? grandTotal
        : Math.max(grandTotal - collectedNow, 0);

  // Only checked when the GST block is open, so ordinary orders are unaffected.
  const gstinError = isBusinessOrder ? gstinIssue(customerGstin) : null;

  const youIssue = ((): string | null => {
    if (isLink) return null;
    if (customerName.trim().length < 2) return "Add customer name";
    if (!/^[0-9+\-\s]{7,15}$/.test(customerPhone.trim())) return "Enter a valid customer phone";
    if (isBusinessOrder && customerCompanyName.trim().length < 2) return "Add company name";
    if (gstinError !== null) return "Fix the GSTIN";
    if (fulfillment === "DELIVERY" && !recipientIsCustomer) {
      if (recipientName.trim().length < 2) return "Add recipient name";
      if (!/^[0-9+\-\s]{7,15}$/.test(deliveryPhone.trim())) return "Enter a valid recipient phone";
    }
    return null;
  })();

  const addressIssue = ((): string | null => {
    if (isLink || fulfillment === "PICKUP") return null;
    if (line1.trim().length < 3) return "Add address line 1";
    if (!/^\d{6}$/.test(pincode)) return "Enter a 6-digit pincode";
    if (pincodeChecking) return "Checking pincode…";
    if (!billingSameAsDelivery) {
      if (billLine1.trim().length < 3) return "Add billing address line 1";
      if (!/^\d{6}$/.test(billPincode)) return "Enter a 6-digit billing pincode";
    }
    return null;
  })();

  /** First thing stopping submit, in form order — shown as the button's tooltip. */
  const submitBlocker = ((): string | null => {
    const itemIssue = orderItemsIssue(items);
    if (itemIssue) return itemIssue;
    if (isLink) {
      if (uploading) return "Uploading…";
      return null;
    }
    if (youIssue) return youIssue;
    if (!deliveryDate) return `Pick a ${fulfillment === "PICKUP" ? "pickup" : "delivery"} date`;
    if (addressIssue) return addressIssue;
    if (!advanceValid) {
      return paymentPlan === "FULL"
        ? "Payment lines must add up to the total"
        : "Add the amount collected now";
    }
    if (uploading) return "Uploading…";
    if (pincodeChecking) return "Checking pincode…";
    return null;
  })();

  const stepIssue = (id: OrderStepId): string | null => {
    switch (id) {
      case "order":
        return orderItemsIssue(items);
      case "when":
        return deliveryDate
          ? null
          : `Pick a ${fulfillment === "PICKUP" ? "pickup" : "delivery"} date`;
      case "you":
        return youIssue;
      case "address":
        return addressIssue;
      case "pay":
        if (isLink) return uploading ? "Uploading…" : null;
        if (!advanceValid) {
          return paymentPlan === "FULL"
            ? "Payment lines must add up to the total"
            : "Add the amount collected now";
        }
        if (uploading) return "Uploading…";
        return null;
    }
  };

  const orderSteps = useOrderSteps({
    mode: isLink ? "link" : "place",
    fulfillment,
    isStepValid: (id) => stepIssue(id) === null,
  });

  const canSubmit = submitBlocker === null;
  const pending = create.isPending || createLink.isPending || addingProducts;

  const slot = useMemo(() => TIME_SLOTS.find((s) => s.key === slotKey) ?? TIME_SLOTS[0], [slotKey]);

  const recapLines = useMemo<OrderStepRecapLine[]>(() => {
    return completedOrderSteps(orderSteps.steps, orderSteps.current).map((id) => {
      switch (id) {
        case "order":
          return {
            id,
            label: orderSteps.labels.order,
            value: summarizeNamedQty(
              items.map((it, i) => ({
                name: it.productName.trim() || `Item ${i + 1}`,
                qty: Number(it.qty) || 0,
              })),
            ),
          };
        case "when":
          return {
            id,
            label: orderSteps.labels.when,
            value: [
              fulfillment === "PICKUP" ? "Pickup" : "Delivery",
              deliveryDate ? formatDay(deliveryDate) : null,
              slot.label,
            ]
              .filter(Boolean)
              .join(" · "),
          };
        case "you":
          return {
            id,
            label: orderSteps.labels.you,
            value: [customerName.trim(), customerPhone.trim()].filter(Boolean).join(" · ") || "—",
          };
        case "address":
          return {
            id,
            label: orderSteps.labels.address,
            value: addressSummary(line1, line2, landmark, pincode),
          };
        case "pay":
          return { id, label: orderSteps.labels.pay, value: "—" };
      }
    });
  }, [
    orderSteps.steps,
    orderSteps.current,
    orderSteps.labels,
    items,
    fulfillment,
    deliveryDate,
    slot.label,
    customerName,
    customerPhone,
    line1,
    line2,
    landmark,
    pincode,
  ]);

  const submit = async () => {
    setError(null);
    try {
      const savedImages: CatalogSaveEntry[] = [];
      setUploading(true);
      const linkItems = [];
      const itemPayloads = [];
      for (const it of items) {
        const referenceImageUrls = await resolveReferenceImageUrls(it);
        savedImages.push({ item: it, referenceImageUrl: referenceImageUrls[0] ?? null });
        if (isLink) {
          linkItems.push(
            toOrderLinkItemPayload(it, referenceImageUrls, flavours, allToppings, allAddons),
          );
        } else {
          itemPayloads.push(
            toOfflineOrderItemPayload(it, referenceImageUrls, flavours, allToppings, allAddons),
          );
        }
      }
      setUploading(false);

      const addToProductList = async () => {
        setAddingProducts(savedImages.some(({ item }) => wantsCatalogSave(item)));
        const failed = await saveItemsToCatalog(
          savedImages,
          allToppings,
          allAddons,
          createProduct.mutateAsync,
        );
        setAddingProducts(false);
        if (failed.length > 0) {
          window.alert(
            `${isLink ? "Link saved" : "Order placed"}, but these couldn't be added to the product list:\n\n${failed.join("\n")}`,
          );
        }
      };

      if (isLink) {
        const locked =
          deliveryFeeInput.trim() !== "" ? Math.max(0, Number(deliveryFeeInput) || 0) : null;
        const link = await createLink.mutateAsync({
          items: linkItems,
          customerName: customerName.trim() || null,
          customerPhone: customerPhone.trim() || null,
          adminNotes: adminNotes.trim() || null,
          expiresInDays: expiresInDays ? Number(expiresInDays) : null,
          discountType: discount > 0 ? discountType : null,
          discountValue: discount > 0 ? Number(discountValue) : null,
          deliveryFee: locked,
          deliveryPaidToRider,
          allowOnlinePayment,
        });
        clearDraft(PLACE_DRAFT_KEY);
        await addToProductList();
        setCreatedLink({ token: link.token, url: orderLinkUrl(link.token) });
        return;
      }

      const payments: {
        method: "cash" | "upi" | "netbanking";
        amount: number;
        screenshotUrl?: string | null;
      }[] = [];
      if (paymentPlan !== "ON_DELIVERY") {
        setUploading(true);
        for (const line of paymentLines) {
          const amount =
            paymentPlan === "FULL" && paymentLines.length === 1 && line.amount.trim() === ""
              ? grandTotal
              : Number(line.amount) || 0;
          if (amount <= 0) continue;
          let screenshotUrl: string | null = line.screenshotUrl ?? null;
          if (line.screenshotFile) {
            const res = await uploadImage(line.screenshotFile, "payment-screenshot");
            screenshotUrl = res.publicUrl;
          }
          payments.push({ method: line.method, amount, screenshotUrl });
        }
        setUploading(false);
      }

      const payload = {
        items: itemPayloads,

        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim() || null,
        customerCompanyName: isBusinessOrder ? customerCompanyName.trim() : null,
        customerGstin: isBusinessOrder ? customerGstin : null,

        fulfillment,
        deliveryAddress:
          fulfillment === "DELIVERY"
            ? {
                line1: line1.trim(),
                line2: line2.trim() || null,
                landmark: landmark.trim() || null,
                mapSearchQuery: riderSearchQuery({
                  mapSearchQuery,
                  line1,
                  line2,
                  landmark,
                  city: pincodeInfo?.city ?? (place?.city || zoneCity.trim() || null),
                  pincode,
                }),
                pincode,
                city: pincodeInfo?.city ?? (place?.city || zoneCity.trim() || null),
                area: pincodeInfo?.area ?? (zoneArea.trim() || null),
                state: pincodeInfo?.state ?? (place?.state || null),
                stateCode: pincodeInfo?.stateCode ?? (place?.stateCode || null),
              }
            : null,
        recipientName:
          fulfillment === "DELIVERY"
            ? (recipientIsCustomer ? customerName : recipientName).trim()
            : null,
        deliveryPhone:
          fulfillment === "DELIVERY"
            ? (recipientIsCustomer ? customerPhone : deliveryPhone).trim()
            : null,
        billingAddress:
          fulfillment === "DELIVERY" && !billingSameAsDelivery
            ? {
                line1: billLine1.trim(),
                line2: billLine2.trim() || null,
                landmark: billLandmark.trim() || null,
                mapSearchQuery: riderSearchQuery({
                  mapSearchQuery: billMapSearchQuery,
                  line1: billLine1,
                  line2: billLine2,
                  landmark: billLandmark,
                  pincode: billPincode,
                }),
                pincode: billPincode,
                city: null,
                area: null,
                state: null,
                stateCode: null,
              }
            : null,
        billingSameAsDelivery: fulfillment === "DELIVERY" ? billingSameAsDelivery : undefined,
        isSurpriseGift: hasOtherRecipient && isSurpriseGift,
        deliveryDate,
        placedOn: isPastOrder ? placedOn : undefined,
        deliverySlotKey: slot.key,
        deliverySlotLabel: slot.label,

        customerNotes: customerNotes.trim() || null,
        adminNotes: adminNotes.trim() || null,
        paymentMode: paymentPlan === "FULL" ? ("FULL" as const) : ("ADVANCE" as const),
        payments,
        discountType: discount > 0 ? discountType : null,
        discountValue: discount > 0 ? Number(discountValue) : null,
        deliveryFee: fulfillment === "DELIVERY" ? deliveryFee : undefined,
        deliveryPaidToRider,
        saveDeliveryPincode:
          unlistedPincode && canSavePincode && savePincode
            ? {
                city: zoneCity.trim() || place?.city?.trim() || "Kolkata",
                area: zoneArea.trim() || null,
                district: zoneDistrict,
              }
            : undefined,
      };

      const order = await create.mutateAsync(payload);
      clearDraft(PLACE_DRAFT_KEY);
      await addToProductList();
      navigate(`/orders/${order.orderNumber}`);
    } catch (err) {
      setUploading(false);
      setError(err instanceof Error ? err.message : "Failed to place order");
    }
  };

  if (createdLink) return <OrderLinkCreatedView created={createdLink} />;

  const submitLabel = uploading
    ? "Uploading…"
    : addingProducts
      ? "Adding to product list…"
      : pending
        ? isLink
          ? "Saving…"
          : isPastOrder
            ? "Saving…"
            : "Placing order…"
        : isLink
          ? "Create link"
          : isPastOrder
            ? "Save past order"
            : "Place order";

  const primaryIssue = orderSteps.isLast
    ? submitBlocker
    : orderSteps.canAdvance
      ? null
      : stepIssue(orderSteps.current);
  const showPrimaryBlocker = primaryIssue !== null && !uploading && !pending;
  const primaryLabel = orderSteps.isLast ? submitLabel : "Next";
  const onPrimary = () => {
    if (orderSteps.isLast) void submit();
    else orderSteps.goNext();
  };

  return (
    <div>
      <Link
        to="/offline-orders"
        className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-brand-500"
      >
        <ArrowLeft className="h-3 w-3" /> Back to offline orders
      </Link>
      <h1 className="mt-2 text-xl font-semibold text-slate-900 sm:mt-3 sm:text-2xl">
        New offline order
      </h1>
      <p className="mt-1 hidden text-sm text-slate-500 sm:block">
        {isLink
          ? "Lock the items and price, then send a link. The customer fills contact and address."
          : "Enter items and the customer's details. The order is placed straight away."}
      </p>
      <div className="mt-3 grid w-full grid-cols-2 gap-2 sm:max-w-xl">
        <ToggleButton
          active={!isLink}
          onClick={() => setFinish("place")}
          icon={<Store className="h-4 w-4" />}
          title="Place now"
          subtitle="You have all the details"
        />
        <ToggleButton
          active={isLink}
          onClick={() => setFinish("link")}
          icon={<Link2 className="h-4 w-4" />}
          title="Send link"
          subtitle="Customer finishes on WhatsApp"
        />
      </div>

      <OrderStepper
        className="mt-4 sm:mt-6"
        steps={orderSteps.steps.map((id) => ({ id, label: orderSteps.labels[id] }))}
        currentId={orderSteps.current}
        onJump={orderSteps.jumpTo}
        onBack={orderSteps.goBack}
        isFirst={orderSteps.isFirst}
        title={orderSteps.title}
        recap={<OrderStepRecap lines={recapLines} onEdit={orderSteps.jumpTo} />}
        asideClassName="hidden lg:block"
        footerClassName="lg:hidden"
        aside={
          <div>
            <OfflineOrderSummary
              items={items}
              subtotal={subtotal}
              discount={discount}
              discountType={discountType}
              discountValue={discountValue}
              isLink={isLink}
              deliveryFeeInput={deliveryFeeInput}
              deliveryPaidToRider={deliveryPaidToRider}
              deliveryPriced={deliveryPriced}
              deliveryFee={deliveryFee}
              gstOnTop={gstOnTop}
              grandTotal={grandTotal}
              paymentPlan={paymentPlan}
              pendingAmount={pendingAmount}
              collectedNow={collectedNow}
              error={error}
            />
            <div className="mt-3 flex items-center gap-3">
              {!orderSteps.isFirst && (
                <OrderStepIconButton direction="back" onClick={orderSteps.goBack} />
              )}
              <StepPrimaryButton
                id="desktop-step-primary-blocker"
                label={primaryLabel}
                icon={!orderSteps.isLast}
                issue={showPrimaryBlocker ? primaryIssue : null}
                disabled={orderSteps.isLast ? !canSubmit || pending : pending}
                onClick={onPrimary}
              />
            </div>
          </div>
        }
        total={
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500">Total</p>
            <p className="text-base font-semibold text-slate-900 tabular-nums">
              ₹{grandTotal.toFixed(gstOnTop > 0 ? 2 : 0)}
            </p>
          </div>
        }
        primary={(placement) => (
          <StepPrimaryButton
            id={placement === "inline" ? "inline-step-primary-blocker" : "step-primary-blocker"}
            label={primaryLabel}
            icon={!orderSteps.isLast}
            issue={showPrimaryBlocker ? primaryIssue : null}
            disabled={orderSteps.isLast ? !canSubmit || pending : pending}
            onClick={onPrimary}
          />
        )}
      >
        {orderSteps.current === "order" && (
          <OrderItemsEditor
            items={items}
            patchItem={patchItem}
            removeItem={removeItem}
            addItem={addItem}
            onReorder={setItems}
            footer={
              <OrderDiscountOnTotal
                subtotal={subtotal}
                discount={discount}
                type={discountType}
                value={discountValue}
                onType={setDiscountType}
                onValue={setDiscountValue}
              />
            }
          />
        )}

        {orderSteps.current === "when" && (
          <Section>
            <div className="grid grid-cols-2 gap-2">
              <ToggleButton
                active={fulfillment === "DELIVERY"}
                onClick={() => setFulfillment("DELIVERY")}
                icon={<Truck className="h-4 w-4" />}
                title="Delivery"
                subtitle="To their address"
              />
              <ToggleButton
                active={fulfillment === "PICKUP"}
                onClick={() => setFulfillment("PICKUP")}
                icon={<Store className="h-4 w-4" />}
                title="Pickup"
                subtitle="From the store"
              />
            </div>
            <div className={cn(pairGrid, "mt-3")}>
              <Field label="Date" required>
                <input
                  type="date"
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  className={cn(inputClass, "min-w-0")}
                />
              </Field>
              <Field label="Time slot" required>
                <select
                  value={slotKey}
                  onChange={(e) => setSlotKey(e.target.value)}
                  className={selectClass}
                >
                  {TIME_SLOTS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </Field>
              {isPastOrder && (
                <>
                  <Field label="Order placed on" required>
                    <input
                      type="date"
                      max={deliveryDate}
                      value={placedOn}
                      onChange={(e) => {
                        setPlacedOnInput(e.target.value);
                        setPlacedOnTouched(true);
                      }}
                      className={cn(inputClass, "min-w-0")}
                    />
                  </Field>
                  <p className="col-span-2 -mt-1 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Past order: placed {formatDay(placedOn)}, saved as Delivered, bill dated{" "}
                    {formatDay(deliveryDate)}.
                  </p>
                </>
              )}
            </div>
          </Section>
        )}

        {orderSteps.current === "you" && (
          <Section>
            <div className={pairGrid}>
              <Field label="Name" required hint="Type to search past customers">
                <CustomerLookupField
                  value={customerName}
                  onChange={setCustomerName}
                  onSelect={applyCustomerHit}
                  placeholder="Aarav Kumar"
                />
              </Field>
              <Field label="Phone" required hint="Type to search by number">
                <CustomerLookupField
                  type="tel"
                  value={customerPhone}
                  onChange={setCustomerPhone}
                  onSelect={applyCustomerHit}
                  placeholder="9876543210"
                />
              </Field>
              <CheckboxRow
                checked={showEmail}
                onChange={setShowEmail}
                title="Add email"
                subtitle="Optional — confirmation email"
              />
              {showEmail && (
                <Field label="Email" className="col-span-2">
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="Optional — gets the confirmation email"
                    className={inputClass}
                  />
                </Field>
              )}
              <CheckboxRow
                checked={isBusinessOrder}
                onChange={setIsBusinessOrder}
                title="Business order — needs a GST invoice"
              />
              {isBusinessOrder && (
                <>
                  <Field label="Company name" required className="col-span-2 sm:col-span-1">
                    <input
                      value={customerCompanyName}
                      onChange={(e) => setCustomerCompanyName(e.target.value)}
                      placeholder="Registered business name"
                      className={inputClass}
                    />
                  </Field>
                  <Field
                    label="GSTIN"
                    required
                    error={gstinError ?? undefined}
                    className="col-span-2 sm:col-span-1"
                  >
                    <input
                      value={customerGstin}
                      onChange={(e) =>
                        setCustomerGstin(normalizeGstin(e.target.value).slice(0, 15))
                      }
                      placeholder="27AAACR5055K1Z7"
                      spellCheck={false}
                      className={`${inputClass} font-mono tracking-wide`}
                    />
                  </Field>
                </>
              )}
              {fulfillment === "DELIVERY" && (
                <>
                  <CheckboxRow
                    checked={recipientIsCustomer}
                    onChange={setRecipientIsCustomer}
                    title="Recipient is the customer"
                    subtitle="Uncheck to deliver to someone else"
                  />
                  {!recipientIsCustomer && (
                    <>
                      <Field label="Recipient name" required>
                        <input
                          value={recipientName}
                          onChange={(e) => setRecipientName(e.target.value)}
                          placeholder="Who receives it"
                          className={inputClass}
                        />
                      </Field>
                      <Field label="Recipient phone" required>
                        <input
                          type="tel"
                          value={deliveryPhone}
                          onChange={(e) => setDeliveryPhone(e.target.value)}
                          placeholder="9876543210"
                          className={inputClass}
                        />
                      </Field>
                      <CheckboxRow
                        checked={isSurpriseGift}
                        onChange={setIsSurpriseGift}
                        title="Surprise gift"
                        subtitle="Contact the buyer only, not the recipient"
                      />
                    </>
                  )}
                </>
              )}
            </div>
          </Section>
        )}

        {orderSteps.current === "address" && (
          <Section>
            <div className="space-y-3">
              {savedAddresses.length > 1 && (
                <Field label="Use address">
                  <select
                    value={pickedAddressId}
                    onChange={(e) => {
                      const addr = savedAddresses.find((a) => a.id === e.target.value);
                      if (addr) applyLookupAddress(addr);
                    }}
                    className={selectClass}
                  >
                    <option value="">Choose a saved address</option>
                    {savedAddresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} · {a.line1}
                        {a.pincode ? ` · ${a.pincode}` : ""}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <CompactAddressFields
                searchValue={mapSearchQuery}
                onSearchChange={setMapSearchQuery}
                onPlaceSelect={(place) => {
                  if (place.line1) setLine1(place.line1);
                  if (place.pincode) {
                    skipTableFeeRef.current = false;
                    setLastChargedFee(null);
                    setPincode(place.pincode);
                  }
                  setPickedPlace(place);
                }}
                line1={line1}
                line2={line2}
                landmark={landmark}
                pincode={pincode}
                onLine1={setLine1}
                onLine2={setLine2}
                onLandmark={setLandmark}
                onPincode={(value) => {
                  skipTableFeeRef.current = false;
                  setLastChargedFee(null);
                  setPincode(value);
                }}
                besidePincode={
                  <label className="min-w-0">
                    <span className="mb-0.5 block text-[11px] font-medium text-slate-500">
                      Delivery ₹
                    </span>
                    <input
                      inputMode="decimal"
                      value={deliveryFeeInput}
                      onChange={(e) => setDeliveryFeeInput(e.target.value.replace(/[^0-9.]/g, ""))}
                      placeholder={unlistedPincode ? "Enter charge" : "From pincode"}
                      className={compactAddressInputClass}
                      disabled={!deliveryPriced}
                    />
                  </label>
                }
              />
              {pincode.trim().length > 0 && (pincodeChecking || pincodeInfo || pincodeError) && (
                <p
                  className={cn(
                    "text-xs",
                    pincodeError
                      ? "text-red-700"
                      : unlistedPincode
                        ? "text-amber-700"
                        : "text-emerald-700",
                    pincodeChecking && "text-slate-500",
                  )}
                >
                  {pincodeChecking
                    ? "Checking pincode…"
                    : pincodeError
                      ? pincodeError
                      : unlistedPincode
                        ? `${pincode} isn't in your delivery pincodes. You can still place the order — enter a charge if you're charging for delivery.`
                        : lastChargedFee != null
                          ? `${pincodeInfo?.city ?? ""}${pincodeInfo?.area ? ` · ${pincodeInfo.area}` : ""} · last charged ₹${lastChargedFee.toFixed(0)} — edit if charging differently`
                          : `${pincodeInfo?.city ?? ""}${pincodeInfo?.area ? ` · ${pincodeInfo.area}` : ""} · table rate ₹${Number(pincodeInfo?.deliveryFee ?? 0).toFixed(0)} — edit if charging differently`}
                </p>
              )}
              {unlistedPincode && canSavePincode && (
                <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                  <CheckboxRow
                    checked={savePincode}
                    onChange={setSavePincode}
                    title={`Add ${pincode} to delivery pincodes`}
                    subtitle={
                      deliveryFeeInput.trim()
                        ? `at ₹${deliveryFee.toFixed(0)}, so it fills in next time`
                        : "at this charge, so it fills in next time"
                    }
                  />
                  {savePincode && (
                    <div className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-3 sm:gap-x-4">
                      <Field label="City" required>
                        <input
                          value={zoneCity}
                          onChange={(e) => setZoneCity(e.target.value)}
                          placeholder="Kolkata"
                          className={inputClass}
                        />
                      </Field>
                      <Field label="Area">
                        <input
                          value={zoneArea}
                          onChange={(e) => setZoneArea(e.target.value)}
                          placeholder="New Town"
                          className={inputClass}
                        />
                      </Field>
                      <Field label="District" className="col-span-2 sm:col-span-1">
                        <select
                          value={zoneDistrict}
                          onChange={(e) => setZoneDistrict(e.target.value as DeliveryDistrict)}
                          className={selectClass}
                        >
                          {DISTRICTS.map((d) => (
                            <option key={d.value} value={d.value}>
                              {d.label}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  )}
                </div>
              )}
              {deliveryPriced && (
                <DeliveryPaidToField
                  paidToRider={deliveryPaidToRider}
                  onChange={setDeliveryPaidToRider}
                />
              )}
              <CheckboxRow
                checked={billingSameAsDelivery}
                onChange={setBillingSameAsDelivery}
                title="Billing address same as delivery"
              />
              {!billingSameAsDelivery && (
                <CompactAddressFields
                  searchLabel="Billing address search"
                  searchPlaceholder="Billing building or area"
                  searchValue={billMapSearchQuery}
                  onSearchChange={setBillMapSearchQuery}
                  onPlaceSelect={(place) => {
                    if (place.line1) setBillLine1(place.line1);
                    if (place.pincode) setBillPincode(place.pincode);
                  }}
                  line1={billLine1}
                  line2={billLine2}
                  landmark={billLandmark}
                  pincode={billPincode}
                  onLine1={setBillLine1}
                  onLine2={setBillLine2}
                  onLandmark={setBillLandmark}
                  onPincode={setBillPincode}
                />
              )}
            </div>
          </Section>
        )}

        {orderSteps.current === "pay" && (
          <div className="space-y-4">
            {isLink ? (
              <>
                <Section
                  title="Customer (optional)"
                  subtitle="Prefills the WhatsApp link. They can still edit."
                >
                  <div className={pairGrid}>
                    <Field label="Name">
                      <CustomerLookupField
                        value={customerName}
                        onChange={setCustomerName}
                        onSelect={applyCustomerHit}
                        placeholder="Aarav Kumar"
                      />
                    </Field>
                    <Field label="Phone">
                      <CustomerLookupField
                        type="tel"
                        value={customerPhone}
                        onChange={setCustomerPhone}
                        onSelect={applyCustomerHit}
                        placeholder="9876543210"
                      />
                    </Field>
                  </div>
                </Section>
                <Section
                  title="Delivery (optional)"
                  subtitle="Leave blank to use the customer’s pincode rate when they order."
                >
                  <div className="space-y-3">
                    <Field
                      label="Fix delivery charge as"
                      hint="Rupees. Blank means we charge whatever the pincode table says."
                    >
                      <input
                        inputMode="decimal"
                        value={deliveryFeeInput}
                        onChange={(e) =>
                          setDeliveryFeeInput(e.target.value.replace(/[^0-9.]/g, ""))
                        }
                        placeholder="e.g. 80"
                        className={inputClass}
                      />
                    </Field>
                    <DeliveryPaidToField
                      paidToRider={deliveryPaidToRider}
                      onChange={setDeliveryPaidToRider}
                    />
                  </div>
                </Section>
                <Section
                  title="Link"
                  subtitle="How the customer pays and how long this stays open."
                >
                  <div className="space-y-3">
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-md border border-slate-200 p-3">
                      <input
                        type="checkbox"
                        checked={allowOnlinePayment}
                        onChange={(e) => setAllowOnlinePayment(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-brand-600 focus:ring-brand-500/20"
                      />
                      <span className="text-sm text-slate-700">
                        <span className="font-medium text-slate-900">
                          Collect payment online (Cashfree)
                        </span>
                        <span className="mt-0.5 block text-[11px] text-slate-500">
                          {allowOnlinePayment
                            ? "Customer can pay in full or an advance online, or choose pay on delivery."
                            : "Off: customer pays on delivery or pickup — no gateway fee."}
                        </span>
                        {allowOnlinePayment && !onlinePaymentAvailable && (
                          <span className="mt-1 block text-[11px] text-amber-700">
                            Cashfree isn’t set up on the server yet, so the customer will only see
                            pay on delivery until it is.
                          </span>
                        )}
                      </span>
                    </label>
                    <Field label="Link expires after" hint="Days. Blank = never.">
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={expiresInDays}
                        onChange={(e) => setExpiresInDays(e.target.value)}
                        className={cn(inputClass, "w-24")}
                      />
                    </Field>
                  </div>
                </Section>
              </>
            ) : (
              <Section title="Payment">
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  <ToggleButton
                    active={paymentPlan === "FULL"}
                    onClick={() => setPaymentPlan("FULL")}
                    icon={<Wallet className="h-4 w-4" />}
                    title="Full payment"
                    shortTitle="Full"
                    subtitle="All collected now"
                  />
                  <ToggleButton
                    active={paymentPlan === "ADVANCE"}
                    onClick={() => setPaymentPlan("ADVANCE")}
                    icon={<Hourglass className="h-4 w-4" />}
                    title="Advance"
                    shortTitle="Advance"
                    subtitle="Rest stays pending"
                  />
                  <ToggleButton
                    active={paymentPlan === "ON_DELIVERY"}
                    onClick={() => setPaymentPlan("ON_DELIVERY")}
                    icon={<HandCoins className="h-4 w-4" />}
                    title="Pay on delivery"
                    shortTitle="On delivery"
                    subtitle="Collect later"
                  />
                </div>
                {paymentPlan === "ON_DELIVERY" ? (
                  <p className="mt-3 text-[11px] text-slate-500">
                    Record the payment from the order page when it comes in, even weeks later.
                  </p>
                ) : (
                  <div className="mt-3">
                    <p className="mb-1.5 text-xs font-medium text-slate-700">
                      {paymentPlan === "FULL" ? "Collected now" : "Advance collected"}
                      <span className="ml-1 font-normal text-slate-400">
                        · split across cash / UPI if needed
                      </span>
                    </p>
                    <PaymentLinesEditor lines={paymentLines} onChange={setPaymentLines} />
                    {paymentPlan === "FULL" &&
                      paymentLines.length === 1 &&
                      !paymentLines[0]?.amount && (
                        <p className="mt-1.5 text-[11px] text-slate-500">
                          Leave the amount blank to record the full ₹
                          {grandTotal.toFixed(gstOnTop > 0 ? 2 : 0)}.
                        </p>
                      )}
                    {paymentPlan === "ADVANCE" && collectedNow > 0 && (
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        ₹{collectedNow.toFixed(gstOnTop > 0 ? 2 : 0)} collected · ₹
                        {pendingAmount.toFixed(gstOnTop > 0 ? 2 : 0)} pending
                      </p>
                    )}
                  </div>
                )}
              </Section>
            )}
            <Section title="Notes">
              <div className={cn("grid grid-cols-1 gap-3 sm:gap-4", !isLink && "sm:grid-cols-2")}>
                {!isLink && (
                  <Field label="For kitchen / delivery">
                    <textarea
                      rows={2}
                      value={customerNotes}
                      onChange={(e) => setCustomerNotes(e.target.value)}
                      placeholder="Handle gently, ring bell twice…"
                      className={cn(textareaClass, "min-h-0")}
                    />
                  </Field>
                )}
                <Field label="Internal (admin only)">
                  <textarea
                    rows={2}
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    placeholder="Called on WhatsApp, paid ₹500 advance…"
                    className={cn(textareaClass, "min-h-0")}
                  />
                </Field>
              </div>
            </Section>
          </div>
        )}
      </OrderStepper>
    </div>
  );
}

/** Two columns even on phones, so short fields pair up instead of stacking. */
const pairGrid = "grid grid-cols-2 gap-x-2 gap-y-3 sm:gap-x-4";

/**
 * With `collapsible`, the section folds down to its title and `summary` below
 * the lg breakpoint, where the form is one long column. From lg up it stays open.
 */
function Section({
  title,
  subtitle,
  summary,
  collapsible = false,
  children,
}: {
  title?: string;
  subtitle?: string;
  summary?: React.ReactNode;
  collapsible?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(!collapsible);
  const collapsed = collapsible && !open;

  if (!collapsible) {
    return (
      <section className="rounded-card border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        {title && <h2 className="mb-3 text-sm font-semibold text-slate-900">{title}</h2>}
        {children}
      </section>
    );
  }

  return (
    <section className="rounded-card border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-start gap-2 text-left lg:pointer-events-none"
      >
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {collapsed && summary && (
            <p className="mt-0.5 truncate text-xs text-slate-500 lg:hidden">{summary}</p>
          )}
          {subtitle && (
            <p className={cn("mt-0.5 text-xs text-slate-500", collapsed && "hidden lg:block")}>
              {subtitle}
            </p>
          )}
        </div>
        <ChevronDown
          className={cn(
            "mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform lg:hidden",
            open && "rotate-180",
          )}
        />
      </button>
      <div className={cn("mt-3", collapsed && "hidden lg:block")}>{children}</div>
    </section>
  );
}

function CheckboxRow({
  checked,
  onChange,
  title,
  subtitle,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  subtitle?: string;
}) {
  return (
    <label className="col-span-2 flex cursor-pointer items-start gap-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-brand-600 focus:ring-brand-500/20"
      />
      <span className="text-sm text-slate-700">
        <span className="font-medium">{title}</span>
        {subtitle && <span className="text-xs text-slate-500"> — {subtitle}</span>}
      </span>
    </label>
  );
}

function ToggleButton({
  active,
  onClick,
  icon,
  title,
  shortTitle,
  subtitle,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  /** With it, phones get a centred, icon-less button so three fit in a row. */
  shortTitle?: string;
  subtitle: string;
}) {
  const compact = shortTitle !== undefined;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={compact ? title : undefined}
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition",
        compact && "justify-center px-1.5 sm:justify-start sm:px-2.5",
        active
          ? "bg-brand-50/50 border-brand-500 ring-1 ring-brand-500/30"
          : "hover:border-brand-300 border-slate-200 bg-white",
      )}
    >
      <span
        className={cn(
          "h-7 w-7 shrink-0 items-center justify-center rounded-md",
          compact ? "hidden sm:flex" : "flex",
          active ? "bg-brand-500 text-white" : "bg-slate-100 text-slate-500",
        )}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span
          className={cn(
            "block text-sm font-medium",
            active ? "text-brand-700 sm:text-slate-900" : "text-slate-900",
          )}
        >
          {compact ? (
            <>
              <span className="sm:hidden">{shortTitle}</span>
              <span className="hidden sm:inline">{title}</span>
            </>
          ) : (
            title
          )}
        </span>
        <span className="hidden truncate text-xs text-slate-500 sm:block">{subtitle}</span>
      </span>
    </button>
  );
}

function StepPrimaryButton({
  id,
  label,
  icon,
  issue,
  disabled,
  onClick,
}: {
  id: string;
  label: string;
  icon?: boolean;
  issue: string | null;
  disabled: boolean;
  onClick: () => void;
}) {
  const show = issue !== null;
  return (
    <div
      className={cn("group relative", icon ? "shrink-0" : "min-w-0 flex-1")}
      tabIndex={show ? 0 : undefined}
      aria-describedby={show ? id : undefined}
    >
      {icon ? (
        <OrderStepIconButton
          direction="next"
          label="Next"
          onClick={onClick}
          disabled={disabled}
          className={show ? "pointer-events-none" : undefined}
        />
      ) : (
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          className={cn(submitClass, "w-full", show && "pointer-events-none")}
        >
          {label}
        </button>
      )}
      {show && (
        <span
          id={id}
          role="tooltip"
          className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-white opacity-0 shadow-lg transition group-focus-within:opacity-100 group-hover:opacity-100 group-focus:opacity-100 after:absolute after:top-full after:left-1/2 after:-translate-x-1/2 after:border-4 after:border-transparent after:border-t-slate-900"
        >
          {issue}
        </span>
      )}
    </div>
  );
}

function OfflineOrderSummary({
  items,
  subtotal,
  discount,
  discountType,
  discountValue,
  isLink,
  deliveryFeeInput,
  deliveryPaidToRider,
  deliveryPriced,
  deliveryFee,
  gstOnTop,
  grandTotal,
  paymentPlan,
  pendingAmount,
  collectedNow,
  error,
}: {
  items: { id: string; productName: string; qty: string | number; unitPrice: string | number }[];
  subtotal: number;
  discount: number;
  discountType: ManualDiscountType;
  discountValue: string;
  isLink: boolean;
  deliveryFeeInput: string;
  deliveryPaidToRider: boolean;
  deliveryPriced: boolean;
  deliveryFee: number;
  gstOnTop: number;
  grandTotal: number;
  paymentPlan: "FULL" | "ADVANCE" | "ON_DELIVERY";
  pendingAmount: number;
  collectedNow: number;
  error: string | null;
}) {
  return (
    <div className="rounded-card border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="text-sm font-semibold text-slate-900">Summary</h2>
      <div className="mt-3 space-y-1.5 text-sm">
        {items.map((it, idx) => (
          <div key={it.id} className="flex justify-between text-slate-700">
            <span className="truncate pr-2">
              {it.productName.trim() || `Item ${idx + 1}`}
              {Number(it.qty) > 1 ? ` × ${it.qty}` : ""}
            </span>
            <span className="tabular-nums">
              ₹{(Number(it.unitPrice || 0) * Number(it.qty || 0)).toFixed(0)}
            </span>
          </div>
        ))}
        <div className="flex justify-between border-t border-slate-100 pt-2 text-slate-700">
          <span>Subtotal</span>
          <span className="tabular-nums">₹{subtotal.toFixed(0)}</span>
        </div>
        {discount > 0 && (
          <div className="flex justify-between text-emerald-700">
            <span>
              Discount
              {discountType === "PERCENT" ? ` (${discountValue}%)` : ""}
            </span>
            <span className="tabular-nums">−₹{discount.toFixed(0)}</span>
          </div>
        )}
        {isLink ? (
          deliveryFeeInput.trim() !== "" && (
            <div
              className={cn(
                "flex justify-between",
                deliveryPaidToRider ? "text-slate-500" : "text-slate-700",
              )}
            >
              <span>
                {deliveryPaidToRider
                  ? "Delivery (locked) · paid to rider, not in total"
                  : "Delivery (locked)"}
              </span>
              <span className="tabular-nums">
                ₹{Math.max(0, Number(deliveryFeeInput) || 0).toFixed(0)}
              </span>
            </div>
          )
        ) : deliveryPriced && deliveryPaidToRider ? (
          <div className="flex justify-between text-slate-500">
            <span>Delivery · paid to rider, not in total</span>
            <span className="tabular-nums">₹{deliveryFee.toFixed(0)}</span>
          </div>
        ) : (
          <div className="flex justify-between text-slate-700">
            <span>Delivery</span>
            <span className="tabular-nums">
              {deliveryPriced ? `₹${deliveryFee.toFixed(0)}` : "—"}
            </span>
          </div>
        )}
        {gstOnTop > 0 && (
          <div className="flex justify-between text-slate-700">
            <span>GST (added)</span>
            <span className="tabular-nums">₹{gstOnTop.toFixed(2)}</span>
          </div>
        )}
        <div className="flex justify-between border-t border-slate-100 pt-2 text-base font-semibold text-slate-900">
          <span>Total</span>
          <span className="tabular-nums">₹{grandTotal.toFixed(gstOnTop > 0 ? 2 : 0)}</span>
        </div>
        {!isLink && paymentPlan === "ON_DELIVERY" && (
          <div className="flex justify-between font-medium text-amber-700">
            <span>Due on delivery</span>
            <span className="tabular-nums">₹{pendingAmount.toFixed(gstOnTop > 0 ? 2 : 0)}</span>
          </div>
        )}
        {!isLink && paymentPlan === "ADVANCE" && collectedNow > 0 && (
          <>
            <div className="flex justify-between text-emerald-700">
              <span>Advance</span>
              <span className="tabular-nums">₹{collectedNow.toFixed(0)}</span>
            </div>
            <div className="flex justify-between font-medium text-amber-700">
              <span>Pending</span>
              <span className="tabular-nums">₹{pendingAmount.toFixed(0)}</span>
            </div>
          </>
        )}
      </div>
      {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
    </div>
  );
}
