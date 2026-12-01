import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/store/auth";
import { useCart } from "@/store/cart";
import { useSavedAddresses } from "@/store/addresses";
import { useCreateOrder } from "@/hooks/useOrders";
import { useCreatePaymentSession, usePaymentConfig } from "@/hooks/usePayments";
import { payWithCashfree } from "@/lib/cashfree";
import { trackBeginCheckout } from "@/lib/analytics";
import { useFreeDelivery, usePreviewCoupon } from "@/hooks/useCoupons";
import { usePincodeCheck, type PincodeCheckResult } from "@/hooks/usePincodeCheck";
import { AddressPlacesSearch } from "@/components/address/AddressPlacesSearch";
import { useAddressSearchFlow } from "@/components/address/useAddressSearchFlow";
import { StateSelect } from "@/components/address/StateSelect";
import { BusinessGstFields } from "@/components/checkout/BusinessGstFields";
import { gstinIssue } from "@/lib/gstin";
import { PRODUCT_COPY } from "@/content/product";
import { cn } from "@/lib/cn";
import { stateNameFromCode, WEST_BENGAL_CODE } from "@/lib/indiaStates";
import { missingDetailsHint, scrollToFirstFieldError } from "@/lib/missingDetails";
import { riderSearchQuery } from "@keyafe/shared";
import { BlockedTooltip } from "@/components/ui/BlockedTooltip";
import { LineExtras } from "@/components/order/LineExtras";
import { ItemQty } from "@/components/order/ItemQty";

type Fulfillment = "DELIVERY" | "PICKUP";

const PHONE_RE = /^[0-9+\-\s]{7,15}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PINCODE_RE = /^\d{6}$/;
const RIDER_SEARCH_ERROR = "Type a place the rider can search (at least 3 characters)";

export function CheckoutPage() {
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const lines = useCart((s) => s.lines);
  const subtotal = useCart((s) => s.subtotal());
  const clear = useCart((s) => s.clear);
  const createOrder = useCreateOrder();
  const pincodeCheck = usePincodeCheck();
  const savedAddresses = useSavedAddresses((s) => s.addresses);
  const addSavedAddress = useSavedAddresses((s) => s.addAddress);
  const fetchSavedAddresses = useSavedAddresses((s) => s.fetchAddresses);

  useEffect(() => {
    if (lines.length > 0) trackBeginCheckout(lines);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Seed defaults from the first cart line so smooth-return-from-PDP flow works.
  const seed = lines[0];
  const [fulfillment, setFulfillment] = useState<Fulfillment>(
    seed?.fulfillment === "pickup" ? "PICKUP" : "DELIVERY",
  );
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [recipientIsMe, setRecipientIsMe] = useState(true);
  const [recipientName, setRecipientName] = useState("");
  const [deliveryPhone, setDeliveryPhone] = useState("");
  const [isSurpriseGift, setIsSurpriseGift] = useState(false);
  const [billingSameAsDelivery, setBillingSameAsDelivery] = useState(true);
  const [billLine1, setBillLine1] = useState("");
  const [billLine2, setBillLine2] = useState("");
  const [billLandmark, setBillLandmark] = useState("");
  const [billMapSearchQuery, setBillMapSearchQuery] = useState("");
  const [billPincode, setBillPincode] = useState("");
  const [billStateCode, setBillStateCode] = useState("");
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [landmark, setLandmark] = useState("");
  const [mapSearchQuery, setMapSearchQuery] = useState("");
  const deliverySearch = useAddressSearchFlow();
  const billingSearch = useAddressSearchFlow();
  const [pincode, setPincode] = useState("");
  // Only collected for pan-India carts; local zones are all West Bengal.
  const [stateCode, setStateCode] = useState("");
  const [isBusinessOrder, setIsBusinessOrder] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [gstin, setGstin] = useState("");
  const [pincodeResult, setPincodeResult] = useState<PincodeCheckResult | null>(null);
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState<string | null>(null);
  const [showNewAddressForm, setShowNewAddressForm] = useState(false);
  const [notes, setNotes] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discount: number;
    waivesDelivery: boolean;
    label: string;
  } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponOpen, setCouponOpen] = useState(false);
  const previewCoupon = usePreviewCoupon();
  const freeDelivery = useFreeDelivery(subtotal);
  const { data: paymentConfig } = usePaymentConfig();
  const onlinePaymentAvailable = paymentConfig?.cashfreeEnabled ?? false;
  const [payMethod, setPayMethod] = useState<"cashfree" | "cod">("cashfree");
  const effectivePayMethod = onlinePaymentAvailable ? payMethod : "cod";
  const createPaymentSession = useCreatePaymentSession();
  const [redirectingToPayment, setRedirectingToPayment] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setName((current) => current || user.name);
      setPhone((current) => current || user.phone);
      setEmail((current) => current || user.email || "");
      void fetchSavedAddresses();
    }
  }, [fetchSavedAddresses, user]);

  const hasOtherRecipient = fulfillment === "DELIVERY" && !recipientIsMe;

  useEffect(() => {
    if (!hasOtherRecipient) setIsSurpriseGift(false);
  }, [hasOtherRecipient]);

  useEffect(() => {
    if (!user || savedAddresses.length === 0) {
      setSelectedSavedAddressId(null);
      setShowNewAddressForm(false);
      return;
    }

    const defaultAddress = savedAddresses.find((address) => address.isDefault) ?? savedAddresses[0];
    if (!selectedSavedAddressId && !showNewAddressForm) {
      setSelectedSavedAddressId(defaultAddress.id);
    }
  }, [savedAddresses, selectedSavedAddressId, showNewAddressForm, user]);

  const applySavedAddress = (address: (typeof savedAddresses)[number]) => {
    setSelectedSavedAddressId(address.id);
    setShowNewAddressForm(false);
    setLine1(address.line1);
    setLine2(address.line2 ?? "");
    setLandmark(address.landmark ?? "");
    setPincode(address.pincode);
    setStateCode(address.stateCode ?? "");
    setMapSearchQuery(
      riderSearchQuery({
        mapSearchQuery: address.mapSearchQuery,
        line1: address.line1,
        city: address.city,
        pincode: address.pincode,
      }),
    );
    const digits = (v: string) => v.replace(/\D/g, "").slice(-10);
    const otherName =
      !!address.recipientName &&
      address.recipientName.trim().toLowerCase() !== name.trim().toLowerCase();
    const otherPhone = !!address.phone && digits(address.phone) !== digits(phone);
    setRecipientIsMe(!otherName && !otherPhone);
    setRecipientName(address.recipientName ?? "");
    setDeliveryPhone(address.phone ?? "");
  };

  // Every line already carries its own delivery date + slot (set on the PDP).
  // Pan-India (courier-shipped) lines intentionally skip that — no local slot.
  const hasOnlyPanIndiaItems = lines.length > 0 && lines.every((l) => l.isPanIndia);
  const scheduledLines = lines.filter((l) => !l.isPanIndia);

  // Place of supply. Local delivery zones are all inside West Bengal, so only
  // courier carts have to ask — and they must, since the state is what decides
  // CGST + SGST versus IGST on the invoice.
  const effectiveStateCode = hasOnlyPanIndiaItems ? stateCode : WEST_BENGAL_CODE;
  const effectiveStateName = stateNameFromCode(effectiveStateCode);
  const missingSchedule = scheduledLines.some((l) => !l.date || !l.slotKey);
  // Recompute against a live tick so the "past slot" state flips right as it expires.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  const expiredLines = useMemo(
    () => scheduledLines.filter((l) => l.date && l.slotKey && isSlotInPast(l.date, l.slotKey, now)),
    [scheduledLines, now],
  );
  const hasExpired = expiredLines.length > 0;

  const listedDeliveryFee = hasOnlyPanIndiaItems
    ? 0
    : fulfillment === "DELIVERY" && pincodeResult?.serviceable
      ? pincodeResult.deliveryFee
      : 0;
  const deliveryIsFree =
    listedDeliveryFee > 0 &&
    (Boolean(appliedCoupon?.waivesDelivery) || Boolean(freeDelivery.data?.active));
  const deliveryFee = deliveryIsFree ? 0 : listedDeliveryFee;
  const discount = appliedCoupon?.discount ?? 0;
  const gstOnTop = useCart((s) => s.gstOnTop(discount));
  const total = Math.max(0, subtotal - discount + deliveryFee + gstOnTop);

  // Auto-lookup pincode as soon as it's 6 digits.
  useEffect(() => {
    if (fulfillment !== "DELIVERY") {
      setPincodeResult(null);
      return;
    }
    if (!PINCODE_RE.test(pincode)) {
      setPincodeResult(null);
      return;
    }
    pincodeCheck.mutate(pincode, {
      onSuccess: (res) => setPincodeResult(res),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pincode, fulfillment]);

  const allErrors = useMemo(() => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = "Enter your name";
    if (!PHONE_RE.test(phone.trim())) e.phone = "Enter a valid phone";
    if (email.trim() && !EMAIL_RE.test(email.trim())) e.email = "Enter a valid email";
    if (isBusinessOrder) {
      if (companyName.trim().length < 2) e.companyName = "Enter the registered business name";
      const issue = gstinIssue(gstin);
      if (issue) e.gstin = issue;
    }
    if (missingSchedule)
      e.schedule = "Each item needs a delivery date. Set it on the product page.";
    if (hasExpired)
      e.schedule =
        expiredLines.length === lines.length
          ? "Your chosen delivery time is in the past. Please pick a new date/slot on the product pages."
          : `${expiredLines.length} of your items have a delivery time that has passed. Update them on the product pages.`;
    if (fulfillment === "DELIVERY") {
      if (deliverySearch.searchRequired && mapSearchQuery.trim().length < 3) {
        e.mapSearchQuery = RIDER_SEARCH_ERROR;
      }
      if (line1.trim().length < 3) e.line1 = "Street address is required";
      if (!PINCODE_RE.test(pincode)) e.pincode = "6-digit pincode";
      // else if (
      //   !hasOnlyPanIndiaItems &&
      //   pincodeResult &&
      //   !pincodeResult.serviceable
      // )
      //   e.pincode =
      //     "We may still deliver here, please call or WhatsApp us to confirm";
      if (hasOnlyPanIndiaItems && !stateCode) e.stateCode = "Select the delivery state";
      if (!recipientIsMe) {
        if (recipientName.trim().length < 2) e.recipientName = "Enter the recipient's name";
        if (!PHONE_RE.test(deliveryPhone.trim())) e.deliveryPhone = "Enter a valid phone";
      }
      if (!billingSameAsDelivery) {
        if (billingSearch.searchRequired && billMapSearchQuery.trim().length < 3) {
          e.billMapSearchQuery = RIDER_SEARCH_ERROR;
        }
        if (billLine1.trim().length < 3) e.billLine1 = "Billing street address is required";
        if (!PINCODE_RE.test(billPincode)) e.billPincode = "6-digit pincode";
        if (hasOnlyPanIndiaItems && !billStateCode) e.billStateCode = "Select the billing state";
      }
    }
    return e;
  }, [
    name,
    phone,
    email,
    missingSchedule,
    hasExpired,
    expiredLines.length,
    lines.length,
    fulfillment,
    mapSearchQuery,
    line1,
    pincode,
    pincodeResult,
    hasOnlyPanIndiaItems,
    stateCode,
    isBusinessOrder,
    companyName,
    gstin,
    recipientIsMe,
    recipientName,
    deliveryPhone,
    billingSameAsDelivery,
    billMapSearchQuery,
    billLine1,
    billPincode,
    billStateCode,
    deliverySearch.searchRequired,
    billingSearch.searchRequired,
  ]);
  const isValid = Object.keys(allErrors).length === 0 && lines.length > 0;
  // Errors stay hidden until the first submit attempt so a fresh form isn't all red.
  const errors: Record<string, string> = showErrors ? allErrors : {};
  const missingHint = missingDetailsHint(allErrors, pincodeResult);
  const showDeliveryManual =
    deliverySearch.showManual || Boolean(errors.line1 || errors.pincode);
  const showBillingManual =
    billingSearch.showManual || Boolean(errors.billLine1 || errors.billPincode);

  if (redirectingToPayment) {
    return (
      <section className="mx-auto max-w-md px-4 py-24 text-center">
        <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-brand-100 border-t-brand-500" />
        <h1 className="font-display text-2xl text-ink-900">Taking you to secure payment…</h1>
        <p className="mt-2 text-sm text-ink-500">
          Order {redirectingToPayment} is saved. Please don’t close this page.
        </p>
      </section>
    );
  }

  if (lines.length === 0) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-20 text-center">
        <h1 className="mb-3 font-display text-3xl text-ink-900">Your cart is empty</h1>
        <p className="mb-6 text-ink-500">Add something delicious before checking out.</p>
        <Link
          to="/"
          className="inline-block rounded-full bg-brand-500 px-6 py-3 text-sm font-medium text-white hover:bg-brand-700"
        >
          Browse the menu
        </Link>
      </section>
    );
  }

  const saveNewAddress = async () => {
    if (!user) return;
    if (
      (deliverySearch.searchRequired && mapSearchQuery.trim().length < 3) ||
      !line1.trim() ||
      !pincode.trim()
    ) {
      setShowErrors(true);
      deliverySearch.openDetails();
      setSubmitError("Please complete the address details before saving.");
      return;
    }

    const created = await addSavedAddress({
      label: "Home",
      recipientName: (recipientIsMe ? name : recipientName).trim() || user.name,
      phone: (recipientIsMe ? phone : deliveryPhone).trim() || user.phone,
      line1: line1.trim(),
      line2: line2.trim() || undefined,
      landmark: landmark.trim() || undefined,
      mapSearchQuery: riderSearchQuery({
        mapSearchQuery,
        line1,
        line2,
        landmark,
        city: pincodeResult?.serviceable ? pincodeResult.city : "Kolkata",
        pincode,
      }),
      city: pincodeResult?.serviceable ? pincodeResult.city : "Kolkata",
      state: effectiveStateName ?? "West Bengal",
      stateCode: effectiveStateCode || WEST_BENGAL_CODE,
      pincode: pincode.trim(),
      isDefault: savedAddresses.length === 0,
    });

    if (!created) {
      return;
    }

    setSelectedSavedAddressId(created.id);
    setShowNewAddressForm(false);
    setSubmitError(null);
    applySavedAddress(created);
  };

  const submit = async () => {
    if (!isValid) {
      setShowErrors(true);
      scrollToFirstFieldError();
      return;
    }
    setSubmitError(null);
    try {
      const deliveryAddress =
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
                pincode,
              }),
              pincode,
              city: pincodeResult?.serviceable ? pincodeResult.city : null,
              area: pincodeResult?.serviceable ? pincodeResult.area : null,
              state: effectiveStateName,
              stateCode: effectiveStateCode,
            }
          : null;

      const billStateName = stateNameFromCode(billStateCode);
      const billingAddress =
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
              state: billStateName ?? effectiveStateName,
              stateCode: billStateCode || effectiveStateCode,
            }
          : null;

      const order = await createOrder.mutateAsync({
        userId: user?.id,
        customerName: name.trim(),
        customerPhone: phone.trim(),
        customerEmail: email.trim() || null,
        customerCompanyName: isBusinessOrder ? companyName.trim() : null,
        customerGstin: isBusinessOrder ? gstin : null,
        fulfillment,
        deliveryAddress,
        recipientName:
          fulfillment === "DELIVERY" ? (recipientIsMe ? name : recipientName).trim() : null,
        deliveryPhone:
          fulfillment === "DELIVERY" ? (recipientIsMe ? phone : deliveryPhone).trim() : null,
        billingAddress,
        billingSameAsDelivery: fulfillment === "DELIVERY" ? billingSameAsDelivery : undefined,
        isSurpriseGift: hasOtherRecipient && isSurpriseGift,
        customerNotes: notes.trim() || null,
        paymentMethod: effectivePayMethod,
        couponCode: appliedCoupon?.code ?? null,
        items: lines.map((l) => ({
          productId: l.productId,
          sizeGrams: l.sizeGrams ?? null,
          sizeLabel: l.sizeLabel ?? null,
          flavourId: l.flavourId ?? null,
          flavourName: l.flavourName ?? null,
          messageOnCake: l.messageOnCake ?? null,
          instructions: l.instructions ?? null,
          deliveryDate: l.isPanIndia ? null : (l.date ?? null),
          deliverySlotKey: l.isPanIndia ? null : (l.slotKey ?? null),
          deliverySlotLabel: l.isPanIndia ? null : (l.slotLabel ?? PRODUCT_COPY.timeSlots[0].label),
          unitPrice: l.unitPrice,
          qty: l.qty,
        })),
      });
      if (order.paymentMethod === "cashfree") {
        setRedirectingToPayment(order.orderNumber);
        clear();
        try {
          const session = await createPaymentSession.mutateAsync(order.id);
          await payWithCashfree(session);
        } catch {
          // The order page offers "Retry payment" / "Pay on delivery".
          navigate(`/order/${order.id}/success`, { replace: true });
        }
        return;
      }
      clear();
      navigate(`/order/${order.id}/success`, { replace: true });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Something went wrong");
    }
  };

  return (
    <section className="mx-auto max-w-6xl px-4 py-10">
      <div className="mb-8">
        <Link to="/cart" className="text-xs text-ink-500 hover:text-brand-500">
          ← Back to cart
        </Link>
        <h1 className="mt-2 font-display text-3xl text-ink-900">Checkout</h1>
        <p className="mt-1 text-sm text-ink-500">
          Continue as a guest — no account needed. We’ll send order updates on WhatsApp to this
          number{isSurpriseGift ? " (we won’t message the recipient)" : ""}.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <FormCard title="1 · Fulfillment">
            <div className="grid grid-cols-2 gap-3">
              <ChoiceButton
                active={fulfillment === "DELIVERY"}
                onClick={() => setFulfillment("DELIVERY")}
                title="Home delivery"
                subtitle="We bring it to your door"
              />
              <ChoiceButton
                active={fulfillment === "PICKUP"}
                onClick={() => setFulfillment("PICKUP")}
                title="Store pickup"
                subtitle="Collect from our bakery"
              />
            </div>
          </FormCard>

          <FormCard title="2 · Your details">
            <div
              className={cn(
                "grid gap-5",
                fulfillment === "DELIVERY" &&
                  "sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-cream-200",
              )}
            >
              <div
                className={cn(
                  "grid grid-cols-2 content-start gap-x-3 gap-y-3",
                  fulfillment === "DELIVERY" && "sm:pr-5",
                )}
              >
                {fulfillment === "DELIVERY" && (
                  <ColumnLabel className="col-span-2">You</ColumnLabel>
                )}
                <Field label="Name" required error={errors.name}>
                  <Input value={name} onChange={setName} placeholder="Aarav Sharma" />
                </Field>
                <Field label="Phone" required error={errors.phone}>
                  <Input
                    value={phone}
                    onChange={setPhone}
                    placeholder="9330048665"
                    inputMode="tel"
                  />
                </Field>
                <Field label="Email (optional)" error={errors.email} className="col-span-2">
                  <Input
                    value={email}
                    onChange={setEmail}
                    placeholder="For the receipt"
                    inputMode="email"
                  />
                </Field>
                <div className="col-span-2">
                  <BusinessGstFields
                    enabled={isBusinessOrder}
                    onEnabledChange={setIsBusinessOrder}
                    companyName={companyName}
                    onCompanyNameChange={setCompanyName}
                    gstin={gstin}
                    onGstinChange={setGstin}
                    companyError={errors.companyName}
                    gstinError={errors.gstin}
                  />
                </div>
              </div>

              {fulfillment === "DELIVERY" && (
                <div className="grid grid-cols-2 content-start gap-x-3 gap-y-3 border-t border-cream-200 pt-4 sm:border-t-0 sm:pt-0 sm:pl-5">
                  <ColumnLabel className="col-span-2">Who is this order for?</ColumnLabel>
                  <div className="col-span-2">
                    <CheckRow
                      checked={recipientIsMe}
                      onChange={setRecipientIsMe}
                      title="Its for me"
                      subtitle="Uncheck if it's for someone else"
                    />
                  </div>
                  {!recipientIsMe && (
                    <>
                      <Field label="Name" required error={errors.recipientName}>
                        <Input
                          value={recipientName}
                          onChange={setRecipientName}
                          placeholder="Who receives it"
                        />
                      </Field>
                      <Field label="Phone" required error={errors.deliveryPhone}>
                        <Input
                          value={deliveryPhone}
                          onChange={setDeliveryPhone}
                          placeholder="9330048665"
                          inputMode="tel"
                        />
                      </Field>
                      <div className="col-span-2">
                        <CheckRow
                          checked={isSurpriseGift}
                          onChange={setIsSurpriseGift}
                          title="Surprise gift"
                          subtitle="We'll confirm with you only, not the recipient"
                        />
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </FormCard>

          {fulfillment === "DELIVERY" && (
            <FormCard title="3 · Delivery details">
              {user && savedAddresses.length > 0 && !showNewAddressForm && (
                <div className="mb-5 space-y-3">
                  <p className="text-xs font-medium tracking-wide text-ink-500 uppercase">
                    Saved addresses
                  </p>
                  <div className="space-y-2">
                    {savedAddresses.map((address) => (
                      <button
                        key={address.id}
                        type="button"
                        onClick={() => applySavedAddress(address)}
                        className={cn(
                          "flex w-full items-start justify-between gap-3 rounded-lg border p-3 text-left transition",
                          selectedSavedAddressId === address.id
                            ? "border-brand-500 bg-brand-100/60"
                            : "border-cream-200 bg-white hover:border-brand-300",
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-ink-900">{address.label}</span>
                            {address.isDefault && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-emerald-700 uppercase">
                                Default
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-sm text-ink-700">
                            {address.recipientName} · {address.phone}
                          </p>
                          <p className="text-xs text-ink-500">
                            {address.line1}
                            {address.line2 ? `, ${address.line2}` : ""} · {address.city} -{" "}
                            {address.pincode}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewAddressForm(true);
                      setSelectedSavedAddressId(null);
                    }}
                    className="hover:text-brand-600 text-sm font-medium text-brand-500"
                  >
                    + Add a new address
                  </button>
                </div>
              )}

              {(!user || savedAddresses.length === 0) && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {user && savedAddresses.length > 0 && (
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowNewAddressForm(false);
                          const defaultAddress =
                            savedAddresses.find((address) => address.isDefault) ??
                            savedAddresses[0];
                          if (defaultAddress) applySavedAddress(defaultAddress);
                        }}
                        className="hover:text-brand-600 text-sm font-medium text-brand-500"
                      >
                        ← Use a saved address
                      </button>
                    </div>
                  )}

                  <Field
                    label="Find your address"
                    required={deliverySearch.searchRequired}
                    error={errors.mapSearchQuery}
                    className="sm:col-span-2"
                  >
                    <AddressPlacesSearch
                      value={mapSearchQuery}
                      onChange={setMapSearchQuery}
                      onStatusChange={deliverySearch.onStatusChange}
                      onNeedManual={deliverySearch.onNeedManual}
                      onPlaceSelect={(place) => {
                        deliverySearch.onPlacePicked();
                        if (place.line1) setLine1(place.line1);
                        if (place.city) setLine2(place.city);
                        if (place.pincode) setPincode(place.pincode);
                        if (place.stateCode) setStateCode(place.stateCode);
                      }}
                    />
                  </Field>
                  {showDeliveryManual && (
                    <>
                  <Field label="Pincode" required error={errors.pincode} className="sm:col-span-2">
                    <div className="flex items-center gap-3">
                      <Input
                        value={pincode}
                        onChange={(v) => setPincode(v.replace(/\D/g, "").slice(0, 6))}
                        placeholder="711202"
                        className="w-32"
                        inputMode="numeric"
                      />
                      <PincodeStatus
                        value={pincode}
                        result={pincodeResult}
                        isChecking={pincodeCheck.isPending}
                        panIndiaOnly={hasOnlyPanIndiaItems}
                      />
                    </div>
                  </Field>
                  <Field
                    label="Address line 1"
                    required
                    error={errors.line1}
                    className="sm:col-span-2"
                  >
                    <Input
                      value={line1}
                      onChange={setLine1}
                      placeholder="Flat / building / street"
                    />
                  </Field>
                  <Field label="Address line 2" className="sm:col-span-2">
                    <Input
                      value={line2}
                      onChange={setLine2}
                      placeholder="Area / locality (optional)"
                    />
                  </Field>
                  <Field label="Landmark" hint="Helps our delivery partner find you">
                    <Input
                      value={landmark}
                      onChange={setLandmark}
                      placeholder="Near the metro station"
                    />
                  </Field>

                  {hasOnlyPanIndiaItems && (
                    <Field
                      label="State"
                      required
                      error={errors.stateCode}
                      hint="Needed for courier delivery and your invoice"
                    >
                      <StateSelect value={stateCode} onChange={setStateCode} />
                    </Field>
                  )}
                    </>
                  )}

                  {user && (
                    <div className="flex justify-end sm:col-span-2">
                      <button
                        type="button"
                        onClick={() => void saveNewAddress()}
                        className="bg-brand-50 text-brand-600 rounded-full border border-brand-500 px-4 py-2 text-sm font-medium transition hover:bg-brand-100"
                      >
                        Save address & continue
                      </button>
                    </div>
                  )}
                </div>
              )}

              <Dialog.Root
                open={showNewAddressForm}
                onOpenChange={(open) => {
                  setShowNewAddressForm(open);
                  if (!open) setSubmitError(null);
                }}
              >
                <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 z-50 bg-ink-900/60 backdrop-blur-sm" />
                  <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[92vw] max-w-xl -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-cream-200 bg-white p-5 shadow-2xl focus:outline-none">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <Dialog.Title className="font-display text-2xl text-ink-900">
                          Add a new address
                        </Dialog.Title>
                        <Dialog.Description className="mt-1 text-sm text-ink-500">
                          Save this address for faster checkout next time.
                        </Dialog.Description>
                      </div>
                      <Dialog.Close
                        className="rounded-full p-1 text-ink-500 transition hover:bg-cream-100 hover:text-ink-900"
                        aria-label="Close address modal"
                      >
                        <svg
                          width={20}
                          height={20}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M18 6L6 18M6 6l12 12" />
                        </svg>
                      </Dialog.Close>
                    </div>

                    <div className="mt-5 grid gap-4 sm:grid-cols-2">
                      <Field
                        label="Find your address"
                        required={deliverySearch.searchRequired}
                        error={errors.mapSearchQuery}
                        className="sm:col-span-2"
                      >
                        <AddressPlacesSearch
                          value={mapSearchQuery}
                          onChange={setMapSearchQuery}
                          onStatusChange={deliverySearch.onStatusChange}
                          onNeedManual={deliverySearch.onNeedManual}
                          onPlaceSelect={(place) => {
                            deliverySearch.onPlacePicked();
                            if (place.line1) setLine1(place.line1);
                            if (place.city) setLine2(place.city);
                            if (place.pincode) setPincode(place.pincode);
                            if (place.stateCode) setStateCode(place.stateCode);
                          }}
                        />
                      </Field>

                      {showDeliveryManual && (
                        <>
                      <Field
                        label="Pincode"
                        required
                        error={errors.pincode}
                        className="sm:col-span-2"
                      >
                        <div className="flex items-center gap-3">
                          <Input
                            value={pincode}
                            onChange={(v) => setPincode(v.replace(/\D/g, "").slice(0, 6))}
                            placeholder="711202"
                            className="w-32"
                            inputMode="numeric"
                          />
                          <PincodeStatus
                            value={pincode}
                            result={pincodeResult}
                            isChecking={pincodeCheck.isPending}
                            panIndiaOnly={hasOnlyPanIndiaItems}
                          />
                        </div>
                      </Field>

                      <Field
                        label="Address line 1"
                        required
                        error={errors.line1}
                        className="sm:col-span-2"
                      >
                        <Input
                          value={line1}
                          onChange={setLine1}
                          placeholder="Flat / building / street"
                        />
                      </Field>

                      <Field label="Address line 2" className="sm:col-span-2">
                        <Input
                          value={line2}
                          onChange={setLine2}
                          placeholder="Area / locality (optional)"
                        />
                      </Field>

                      <Field label="Landmark" hint="Helps our delivery partner find you">
                        <Input
                          value={landmark}
                          onChange={setLandmark}
                          placeholder="Near the metro station"
                        />
                      </Field>

                      {hasOnlyPanIndiaItems && (
                        <Field
                          label="State"
                          required
                          error={errors.stateCode}
                          hint="Needed for courier delivery and your invoice"
                        >
                          <StateSelect value={stateCode} onChange={setStateCode} />
                        </Field>
                      )}
                        </>
                      )}
                    </div>

                    {submitError && (
                      <p className="mt-4 rounded-md bg-brand-100/60 px-3 py-2 text-xs text-brand-700">
                        {submitError}
                      </p>
                    )}

                    <div className="mt-5 flex items-center justify-end gap-3">
                      <Dialog.Close asChild>
                        <button
                          type="button"
                          className="hover:text-brand-600 rounded-full border border-cream-200 bg-white px-4 py-2 text-sm font-medium text-ink-700 transition hover:border-brand-300"
                        >
                          Cancel
                        </button>
                      </Dialog.Close>
                      <button
                        type="button"
                        onClick={() => void saveNewAddress()}
                        className="rounded-full border border-brand-500 bg-brand-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-700"
                      >
                        Save address
                      </button>
                    </div>
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            </FormCard>
          )}

          {fulfillment === "DELIVERY" && (
            <FormCard title="4 · Billing address">
              <label className="mb-4 flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={billingSameAsDelivery}
                  onChange={(e) => setBillingSameAsDelivery(e.target.checked)}
                  className="border-cream-300 text-brand-600 mt-0.5 h-4 w-4 rounded focus:ring-brand-500/20"
                />
                <span>
                  <span className="text-sm font-medium text-ink-900">Same as delivery address</span>
                  <span className="mt-0.5 block text-xs text-ink-500">
                    Uncheck if the invoice should go to a different address
                  </span>
                </span>
              </label>

              {!billingSameAsDelivery && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="Find billing address"
                    required={billingSearch.searchRequired}
                    error={errors.billMapSearchQuery}
                    className="sm:col-span-2"
                  >
                    <AddressPlacesSearch
                      value={billMapSearchQuery}
                      onChange={setBillMapSearchQuery}
                      onStatusChange={billingSearch.onStatusChange}
                      onNeedManual={billingSearch.onNeedManual}
                      onPlaceSelect={(place) => {
                        billingSearch.onPlacePicked();
                        if (place.line1) setBillLine1(place.line1);
                        if (place.city) setBillLine2(place.city);
                        if (place.pincode) setBillPincode(place.pincode);
                        if (place.stateCode) setBillStateCode(place.stateCode);
                      }}
                    />
                  </Field>
                  {showBillingManual && (
                    <>
                  <Field
                    label="Pincode"
                    required
                    error={errors.billPincode}
                    className="sm:col-span-2"
                  >
                    <Input
                      value={billPincode}
                      onChange={(v) => setBillPincode(v.replace(/\D/g, "").slice(0, 6))}
                      placeholder="711202"
                      className="w-32"
                      inputMode="numeric"
                    />
                  </Field>
                  <Field
                    label="Address line 1"
                    required
                    error={errors.billLine1}
                    className="sm:col-span-2"
                  >
                    <Input
                      value={billLine1}
                      onChange={setBillLine1}
                      placeholder="Flat / building / street"
                    />
                  </Field>
                  <Field label="Address line 2" className="sm:col-span-2">
                    <Input
                      value={billLine2}
                      onChange={setBillLine2}
                      placeholder="Area / locality (optional)"
                    />
                  </Field>
                  <Field label="Landmark">
                    <Input
                      value={billLandmark}
                      onChange={setBillLandmark}
                      placeholder="Near the metro station"
                    />
                  </Field>
                  {hasOnlyPanIndiaItems && (
                    <Field label="State" required error={errors.billStateCode}>
                      <StateSelect value={billStateCode} onChange={setBillStateCode} />
                    </Field>
                  )}
                    </>
                  )}
                </div>
              )}
            </FormCard>
          )}

          <FormCard
            title="Anything else?"
            subtitle="Optional notes for the kitchen or delivery team"
          >
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Please call before arriving. Cake to be a surprise…"
              className="w-full rounded-lg border border-cream-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none"
            />
          </FormCard>

          <FormCard
            title="Payment"
            subtitle={
              onlinePaymentAvailable
                ? "Pay securely now, or pay when your order arrives."
                : "Pay when your order arrives."
            }
          >
            {onlinePaymentAvailable ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <ChoiceButton
                  active={payMethod === "cashfree"}
                  onClick={() => setPayMethod("cashfree")}
                  title="Pay online"
                  subtitle="UPI, cards, netbanking — secured by Cashfree"
                />
                <ChoiceButton
                  active={payMethod === "cod"}
                  onClick={() => setPayMethod("cod")}
                  title="Cash on delivery / pickup"
                  subtitle="Pay the delivery partner or at the bakery"
                />
              </div>
            ) : (
              <div className="rounded-lg border border-cream-200 bg-cream-50 px-4 py-3 text-sm text-ink-700">
                <span className="font-medium">Cash on delivery / pickup</span>
                <p className="mt-0.5 text-xs text-ink-500">
                  Pay the delivery partner or at the bakery when you receive the order.
                </p>
              </div>
            )}
          </FormCard>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-card border border-cream-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-display text-lg text-ink-900">Order summary</h2>

            {missingSchedule && (
              <div className="mb-4 rounded-lg border border-brand-500/30 bg-brand-100/40 px-3 py-2 text-xs text-brand-700">
                Some items don't have a delivery date. Go back to those product pages to pick one.
              </div>
            )}

            {hasExpired && (
              <div className="mb-4 rounded-lg border border-brand-500/40 bg-brand-100/60 px-3 py-2 text-xs text-brand-700">
                <p className="font-semibold">Delivery time is in the past</p>
                <p className="mt-0.5">
                  {expiredLines.length === lines.length
                    ? "Please pick a fresh date/slot on the product page."
                    : `${expiredLines.length} item(s) below need a fresh date/slot.`}
                </p>
              </div>
            )}

            <ul className="mb-4 space-y-3">
              {lines.map((l) => {
                const expired = l.date && l.slotKey ? isSlotInPast(l.date, l.slotKey, now) : false;
                return (
                  <li key={l.id} className="flex items-start gap-3 text-sm">
                    {l.image ? (
                      <img
                        src={l.image}
                        alt=""
                        className="h-12 w-12 shrink-0 rounded-md object-cover"
                      />
                    ) : (
                      <div className="h-12 w-12 shrink-0 rounded-md bg-cream-100" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium text-ink-900">{l.name}</span>
                        <ItemQty qty={l.qty} />
                      </p>
                      <p className="truncate text-xs text-ink-500">
                        {[l.sizeLabel, l.flavourName].filter(Boolean).join(" · ")}
                      </p>
                      <LineExtras
                        className="mt-1"
                        instructions={l.instructions}
                        messageOnCake={l.messageOnCake}
                      />
                      {l.date && (
                        <p
                          className={cn(
                            "mt-1 text-[11px] font-medium",
                            expired
                              ? "text-brand-700 line-through decoration-brand-500/50"
                              : "text-brand-700",
                          )}
                        >
                          {formatDate(l.date)}
                          {l.slotLabel && ` · ${l.slotLabel}`}
                          {expired && (
                            <>
                              {" "}
                              <span className="not-italic no-underline">
                                — expired,{" "}
                                <Link to={`/product/${l.slug}`} className="underline">
                                  update
                                </Link>
                              </span>
                            </>
                          )}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-sm font-medium text-ink-900 tabular-nums">
                      ₹{(l.unitPrice * l.qty).toFixed(0)}
                    </span>
                  </li>
                );
              })}
            </ul>
            <hr className="my-3 border-cream-200" />
            <SummaryRow label="Subtotal" value={subtotal} />
            {appliedCoupon && (
              <SummaryRow label={appliedCoupon.label} value={-appliedCoupon.discount} />
            )}
            {fulfillment === "DELIVERY" && (
              <SummaryRow
                label={
                  hasOnlyPanIndiaItems ? "Courier" : deliveryIsFree ? "Delivery (free)" : "Delivery"
                }
                value={
                  hasOnlyPanIndiaItems
                    ? listedDeliveryFee
                    : pincodeResult?.serviceable
                      ? deliveryIsFree
                        ? 0
                        : listedDeliveryFee
                      : null
                }
                hint={
                  hasOnlyPanIndiaItems
                    ? "Ships pan-India"
                    : pincodeResult?.serviceable
                      ? deliveryIsFree
                        ? ((appliedCoupon?.waivesDelivery
                            ? "Included with coupon"
                            : freeDelivery.data?.label) ?? "Free delivery")
                        : undefined
                      : "Enter pincode"
                }
              />
            )}
            {gstOnTop > 0 && <SummaryRow label="GST" value={gstOnTop} />}
            <div className="mt-3">
              {appliedCoupon ? (
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-ink-700">
                    Promo <span className="font-mono text-brand-700">{appliedCoupon.code}</span>
                  </span>
                  <button
                    type="button"
                    className="text-xs text-ink-500 underline-offset-2 hover:underline"
                    onClick={() => {
                      setAppliedCoupon(null);
                      setCouponInput("");
                      setCouponError(null);
                      setCouponOpen(false);
                    }}
                  >
                    Remove
                  </button>
                </div>
              ) : !couponOpen ? (
                <button
                  type="button"
                  onClick={() => setCouponOpen(true)}
                  className="text-left text-xs text-ink-500 underline-offset-2 hover:text-ink-700 hover:underline"
                >
                  Have a promo code?
                </button>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-ink-500">Promo code</p>
                    <button
                      type="button"
                      className="text-ink-400 hover:text-ink-600 text-[11px]"
                      onClick={() => {
                        setCouponOpen(false);
                        setCouponInput("");
                        setCouponError(null);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      className="min-w-0 flex-1 rounded-lg border border-cream-200 px-3 py-2 text-sm tracking-wide uppercase"
                      placeholder="Enter code"
                      autoFocus
                      value={couponInput}
                      onChange={(e) => {
                        setCouponInput(e.target.value);
                        setCouponError(null);
                      }}
                    />
                    <button
                      type="button"
                      className="rounded-lg border border-cream-200 bg-cream-50 px-3 py-2 text-xs font-medium text-ink-700 hover:bg-cream-100 disabled:opacity-50"
                      disabled={!couponInput.trim() || previewCoupon.isPending}
                      onClick={async () => {
                        setCouponError(null);
                        try {
                          const q = await previewCoupon.mutateAsync({
                            code: couponInput,
                            customerPhone: phone,
                            subtotal,
                            items: lines.map((l) => ({
                              productId: l.productId,
                              unitPrice: l.unitPrice,
                              qty: l.qty,
                            })),
                          });
                          setAppliedCoupon({
                            code: q.code,
                            discount: q.discount,
                            waivesDelivery: q.waivesDelivery,
                            label: q.label,
                          });
                          setCouponOpen(false);
                        } catch (err) {
                          setCouponError(
                            err instanceof Error ? err.message : "Couldn’t apply coupon",
                          );
                        }
                      }}
                    >
                      {previewCoupon.isPending ? "…" : "Apply"}
                    </button>
                  </div>
                  {couponError && <p className="text-xs text-red-700">{couponError}</p>}
                </div>
              )}
            </div>
            <hr className="my-3 border-cream-200" />
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-ink-700">Total</span>
              <span className="text-2xl font-semibold text-ink-900 tabular-nums">
                ₹{total.toFixed(2)}
              </span>
            </div>

            {submitError && (
              <p className="mt-3 rounded-md bg-brand-100/60 px-3 py-2 text-xs text-brand-700">
                {submitError}
              </p>
            )}

            <BlockedTooltip message={missingHint} className="mt-5">
              <button
                type="button"
                onClick={submit}
                disabled={createOrder.isPending}
                aria-disabled={!isValid}
                className="block w-full rounded-full bg-brand-500 py-3 text-center text-sm font-medium text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:opacity-50 aria-disabled:hover:bg-brand-500"
              >
                {createOrder.isPending
                  ? "Placing order…"
                  : effectivePayMethod === "cashfree"
                    ? `Pay ₹${total.toFixed(gstOnTop > 0 ? 2 : 0)} securely`
                    : "Place order"}
              </button>
            </BlockedTooltip>
            <p className="mt-2 text-center text-[11px] text-ink-500">
              By placing this order you agree to our{" "}
              <a
                href="/cancellation-policy"
                target="_blank"
                rel="noreferrer"
                className="hover:text-brand-600 underline"
              >
                cancellation &amp; refund policy
              </a>
              .
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}

function FormCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-card border border-cream-200 bg-white p-5 shadow-sm">
      <h2 className="font-display text-lg text-ink-900">{title}</h2>
      {subtitle && <p className="mt-0.5 mb-4 text-xs text-ink-500">{subtitle}</p>}
      <div className={cn(!subtitle && "mt-3")}>{children}</div>
    </section>
  );
}

function ChoiceButton({
  active,
  onClick,
  title,
  subtitle,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  subtitle: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-start gap-0.5 rounded-lg border px-4 py-3 text-left transition",
        active
          ? "border-brand-500 bg-brand-100/60 text-brand-700"
          : "border-cream-200 bg-white text-ink-700 hover:border-brand-300",
      )}
    >
      <span className="text-sm font-medium">{title}</span>
      <span className="text-xs text-ink-500">{subtitle}</span>
    </button>
  );
}

function ColumnLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("text-[11px] font-semibold tracking-wider text-ink-500 uppercase", className)}>
      {children}
    </p>
  );
}

function CheckRow({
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
    <label className="flex cursor-pointer items-start gap-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="border-cream-300 text-brand-600 mt-0.5 h-4 w-4 shrink-0 rounded focus:ring-brand-500/20"
      />
      <span>
        <span className="text-sm font-medium text-ink-900">{title}</span>
        {subtitle && <span className="mt-0.5 block text-xs text-ink-500">{subtitle}</span>}
      </span>
    </label>
  );
}

function Field({
  label,
  hint,
  error,
  required,
  className,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="mb-1 flex items-center gap-1 text-xs font-medium text-ink-700">
        {label}
        {required && <span className="text-brand-500">*</span>}
      </span>
      {children}
      {(hint || error) && (
        <span
          data-field-error={error ? true : undefined}
          className={cn("mt-1 block text-[11px]", error ? "text-brand-700" : "text-ink-500")}
        >
          {error ?? hint}
        </span>
      )}
    </label>
  );
}

function Input({
  value,
  onChange,
  placeholder,
  className,
  inputMode,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  inputMode?: "numeric" | "tel" | "email";
}) {
  return (
    <input
      type="text"
      inputMode={inputMode}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={cn(
        "w-full rounded-lg border border-cream-200 bg-white px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none",
        className,
      )}
    />
  );
}

function PincodeStatus({
  value,
  result,
  isChecking,
  panIndiaOnly,
}: {
  value: string;
  result: PincodeCheckResult | null;
  isChecking: boolean;
  panIndiaOnly?: boolean;
}) {
  if (!PINCODE_RE.test(value)) return null;
  if (panIndiaOnly) {
    return <span className="text-xs text-emerald-700">Ships pan-India via courier</span>;
  }
  if (isChecking) return <span className="text-xs text-ink-500">Checking…</span>;
  if (!result) return null;
  if (!result.serviceable)
    return (
      <span className="text-xs text-brand-700">
        We may still deliver here, please call or WhatsApp us to confirm
      </span>
    );
  const label = [result.city, result.area].filter(Boolean).join(" · ");
  return (
    <span className="text-xs text-emerald-700">
      {label} · ₹{result.deliveryFee} delivery
    </span>
  );
}

function SummaryRow({
  label,
  value,
  hint,
}: {
  label: string;
  value: number | null;
  hint?: string;
}) {
  return (
    <div className="flex items-baseline justify-between py-0.5 text-sm">
      <span className="text-ink-700">{label}</span>
      <span className={cn("tabular-nums", value == null && "text-xs text-ink-500")}>
        {value == null ? hint : `₹${value.toFixed(2)}`}
      </span>
    </div>
  );
}

function formatDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// Returns true if the slot's end time on that date is in the past.
// Uses the local timezone since slot labels (9 AM – 12 PM etc.) are local.
function isSlotInPast(dateIso: string, slotKey: string, now: Date) {
  const slot = PRODUCT_COPY.timeSlots.find((s) => s.key === slotKey);
  if (!slot) return false;
  const [y, m, d] = dateIso.split("-").map(Number);
  if (!y || !m || !d) return false;
  const slotEnd = new Date(y, m - 1, d, slot.endHour, slot.endMinute, 0);
  return slotEnd.getTime() <= now.getTime();
}
