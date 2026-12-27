import { useEffect, useMemo, type ReactNode } from "react";
import { Check, Package, PackagePlus, Pencil, Sparkles, Trash2 } from "lucide-react";
import { useAdminProduct, type AdminProduct } from "@/hooks/useAdminProducts";
import type { AdminTopping } from "@/hooks/useToppings";
import type { AdminAddon } from "@/hooks/useAddons";
import { Field, inputClass, selectClass } from "@/components/form/Field";
import { SuggestCopyButton } from "@/ai/SuggestCopyButton";
import { QtyStepper } from "@/components/form/QtyStepper";
import { SearchableSelect, type SearchableSelectOption } from "@/components/form/SearchableSelect";
import { ImageLightboxThumb } from "@/components/ui/ImageLightboxThumb";
import {
  hasOrderItemExtras,
  OrderItemExtras,
  OrderItemSummary,
} from "@/components/orders/OrderItemSummary";
import { resetCatalogProductPick, type CatalogPicker } from "@/lib/catalogProductOptions";
import { usePublicCakeSizes } from "@/hooks/useCakeSizes";
import {
  availableFixedSkus,
  computeCakeUnitPrice,
  customPoundsToGrams,
  formatCustomPoundLabel,
  getSizeOptionGroup,
  gramsToPoundsInput,
  isGramsWithinBounds,
  matchCakeSizeByGrams,
  optionUnitPrice,
  parseCustomPounds,
} from "@/lib/productConfiguration";
import { CakeSizeField, CAKE_SIZE_OTHER, allowedCakeSizes } from "./CakeSizeField";
import { Price, applyFactor, formatINR } from "@keyafe/shared";
import { cn } from "@/lib/cn";
import { isExtraChargeItem } from "@/lib/extraCharge";
import { composeLineNotes, mergeInstructions } from "./payload";
import type { OrderItemDraft } from "./types";
import { AddonsPanel } from "./AddonGroupPicker";
import { RefImagesPicker } from "./RefImagesPicker";
import { usePizzaCatalogOptions, pizzaSizeLabelForKey } from "./usePizzaCatalogOptions";

export function OrderItemRow({
  index,
  item,
  products,
  catalogPicker,
  shopCategoryOptions,
  flavours,
  allToppings,
  allAddons,
  onPatch,
  onRemove,
  canRemove,
  mode = "take",
  footer,
}: {
  index: number;
  item: OrderItemDraft;
  products: AdminProduct[];
  catalogPicker: CatalogPicker;
  /** Every shop category; null when this staff member can't add products. */
  shopCategoryOptions: SearchableSelectOption[] | null;
  flavours: Array<{ id: string; name: string; additionalAmount: string }>;
  allToppings: AdminTopping[];
  allAddons: AdminAddon[];
  onPatch: (patch: Partial<OrderItemDraft>) => void;
  onRemove: () => void;
  canRemove: boolean;
  mode?: "take" | "edit";
  footer?: ReactNode;
}) {
  const frozen = item.priceFrozen;
  const userPatch = (patch: Partial<OrderItemDraft>) =>
    onPatch(frozen ? { ...patch, priceFrozen: false } : patch);
  const selectedProduct = useMemo(
    () => products.find((p) => p.id === item.productId),
    [products, item.productId],
  );

  const { data: productDetail } = useAdminProduct(
    item.kind === "CATALOG" && item.productId ? item.productId : undefined,
  );
  const { data: cakeSizes = [] } = usePublicCakeSizes();

  const template = productDetail?.template ?? selectedProduct?.template;
  const factor =
    item.kind === "CATALOG"
      ? (productDetail?.priceFactor ?? selectedProduct?.priceFactor ?? null)
      : null;

  const isPizza = item.kind === "CATALOG" && template === "PIZZA";
  const isCakeCatalog = item.kind === "CATALOG" && (template ?? "CAKE") === "CAKE";

  const sizeGroup = getSizeOptionGroup(productDetail);
  const sizeOptions = sizeGroup?.options ?? [];
  const sizePriceMode = sizeGroup?.priceMode ?? "ABSOLUTE";
  const crustOptions = productDetail?.crustOptions ?? [];
  const fixedSkus = availableFixedSkus(productDetail);
  const hasFixedSkus = fixedSkus.length > 0;
  const productFlavourIds = new Set(productDetail?.flavorIds ?? []);
  // Size choices from OptionGroup (not ProductVariant table).
  const hasOptionGroupSize = sizeOptions.length > 0 && !isPizza && !hasFixedSkus;
  const linkedToppingIds = new Set(productDetail?.toppingIds ?? []);
  const linkedToppings = allToppings.filter((t) => linkedToppingIds.has(t.id));
  const availToppings = linkedToppings.filter((t) => t.kind === "TOPPING");
  const linkedAddonIds = new Set(productDetail?.offeredAddonIds ?? productDetail?.addonIds ?? []);
  const catalogAddons = allAddons.filter((a) => a.isActive && linkedAddonIds.has(a.id));
  const customAddons = allAddons.filter(
    (a) => a.isActive && (a.templates ?? []).includes(item.customTemplate),
  );
  const availCondiments = linkedToppings.filter((t) => t.kind === "CONDIMENT");

  // Cake configurator — flavour + pounds with auto price (all CAKE catalog items).
  const isCakeConfigurator = isCakeCatalog && !isPizza && !hasFixedSkus && !hasOptionGroupSize;
  // Other cakes are one flat-priced size, like on the storefront.
  const soldByPound = isCakeConfigurator && !!productDetail?.sellByPound;
  const hasAttachedFlavours = productFlavourIds.size > 0;
  const pickerFlavours = hasAttachedFlavours
    ? flavours.filter((f) => productFlavourIds.has(f.id))
    : flavours;

  const isCustomCake = item.kind === "CUSTOM" && item.customTemplate === "CAKE";
  const isCustomPizza = item.kind === "CUSTOM" && item.customTemplate === "PIZZA";

  const autoPriced = isPizza || isCakeConfigurator || hasOptionGroupSize || hasFixedSkus;

  const pizzaCatalogProducts = useMemo(
    () => products.filter((p) => p.template === "PIZZA"),
    [products],
  );
  const { sizes: pizzaSizePresets, crusts: pizzaCrustPresets } =
    usePizzaCatalogOptions(pizzaCatalogProducts);
  const customPizzaToppings = useMemo(
    () => allToppings.filter((t) => t.isActive && t.kind === "TOPPING"),
    [allToppings],
  );
  const customPizzaCondiments = useMemo(
    () => allToppings.filter((t) => t.isActive && t.kind === "CONDIMENT"),
    [allToppings],
  );

  useEffect(() => {
    if (item.kind !== "CATALOG" || !selectedProduct || !productDetail) return;
    const patch: Partial<OrderItemDraft> = {};
    if (!item.productName) patch.productName = selectedProduct.name;
    const simpleProduct = !autoPriced;
    if (!item.unitPrice && simpleProduct) {
      patch.unitPrice = applyFactor(Number(selectedProduct.basePrice), factor).toFixed(0);
    }
    if (Object.keys(patch).length) onPatch(patch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProduct, productDetail, autoPriced]);

  // Preselect default size from the size OptionGroup (non-pizza).
  useEffect(() => {
    if (!hasOptionGroupSize || !productDetail || item.sizeOptionId) return;
    const matched = optionIdByLabel(sizeOptions, item.sizeLabel);
    if (matched) {
      onPatch({ sizeOptionId: matched });
      return;
    }
    if (frozen || item.sizeLabel.trim()) return;
    const def = sizeOptions.find((o) => o.isDefault) ?? sizeOptions[0];
    if (def?.id) onPatch({ sizeOptionId: def.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasOptionGroupSize, productDetail]);

  // ProductVariant SKU (FIXED_VARIANTS table) — separate from optionGroups.
  useEffect(() => {
    if (!hasFixedSkus || !item.variantId) return;
    const sku = fixedSkus.find((v) => v.id === item.variantId);
    if (!sku) return;
    const attrs = sku.attributes as { weightGrams?: number } | null;
    onPatch({
      ...(frozen ? {} : { unitPrice: applyFactor(sku.price, factor).toFixed(0) }),
      sizeLabel: sku.label,
      sizeGrams: attrs?.weightGrams ? String(attrs.weightGrams) : "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasFixedSkus, item.variantId, productDetail]);

  // OptionGroup size — price respects ABSOLUTE vs DELTA on the group.
  useEffect(() => {
    if (!hasOptionGroupSize || !productDetail) return;
    const picked = sizeOptions.find((o) => o.id === item.sizeOptionId);
    if (!picked) return;
    const base = Number(productDetail.basePrice);
    onPatch({
      ...(frozen
        ? {}
        : {
            unitPrice: applyFactor(optionUnitPrice(base, picked, sizePriceMode), factor).toFixed(0),
          }),
      sizeLabel: picked.label,
      sizeGrams: picked.weightGrams ? String(picked.weightGrams) : "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasOptionGroupSize, item.sizeOptionId, productDetail]);

  // Preselect default size + crust when the pizza detail arrives.
  useEffect(() => {
    if (!isPizza || !productDetail) return;
    const patch: Partial<OrderItemDraft> = {};
    if (!item.sizeOptionId && sizeOptions.length > 0) {
      const matched = optionIdByLabel(sizeOptions, item.sizeLabel);
      if (matched) patch.sizeOptionId = matched;
      else if (!frozen && !item.sizeLabel.trim()) {
        patch.sizeOptionId = sizeOptions.find((o) => o.isDefault)?.id ?? sizeOptions[0].id ?? "";
      }
    }
    if (!item.crustOptionId && crustOptions.length > 0) {
      const matched = optionIdByLabel(crustOptions, item.crustLabel);
      if (matched) patch.crustOptionId = matched;
      else if (!frozen && !item.crustLabel.trim()) {
        patch.crustOptionId = crustOptions.find((o) => o.isDefault)?.id ?? crustOptions[0].id ?? "";
      }
    }
    if (Object.keys(patch).length) onPatch(patch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPizza, productDetail]);

  const catalogCakeSizes = allowedCakeSizes(
    cakeSizes,
    productDetail?.minGrams,
    productDetail?.maxGrams,
  );
  const customCakeSizes = allowedCakeSizes(cakeSizes);

  // Default to 1 lb (or the 1-pound named size) when a pound cake loads.
  useEffect(() => {
    if (!soldByPound) return;
    if (item.customPounds.trim() || item.cakeSizeId || frozen) return;
    const oneLb = catalogCakeSizes.find((s) => s.grams === 500);
    if (oneLb) {
      onPatch({
        cakeSizeId: oneLb.id,
        customPounds: gramsToPoundsInput(oneLb.grams),
        sizeGrams: String(oneLb.grams),
        sizeLabel: oneLb.label,
      });
      return;
    }
    onPatch({ customPounds: "1", cakeSizeId: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soldByPound, productDetail?.id, catalogCakeSizes.length]);

  // Preselect flavour when there's an obvious default.
  useEffect(() => {
    if (!isCakeConfigurator || item.flavourId || item.customFlavour.trim() || frozen) return;
    if (pickerFlavours.length === 0) return;
    onPatch({ flavourId: pickerFlavours[0].id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCakeConfigurator, productDetail?.id, pickerFlavours.length]);

  // Recompute unit price + size label when any pizza selection changes.
  const pickedSize = sizeOptions.find((o) => o.id === item.sizeOptionId);
  const pickedCrust = crustOptions.find((o) => o.id === item.crustOptionId);
  const pickedToppingsFull = allToppings.filter((t) => item.toppingSelections.includes(t.id));

  // Recompute cake price from pounds + flavour.
  useEffect(() => {
    if (!isCakeConfigurator || !productDetail) return;

    const base = Number(productDetail.basePrice);
    const flavour = pickerFlavours.find((f) => f.id === item.flavourId);
    const flavourAdditional = flavour ? Number(flavour.additionalAmount) : 0;
    const addonsDelta = allAddons
      .filter((a) => item.addonSelections.includes(a.id))
      .reduce((s, a) => s + Number(a.priceDelta), 0);

    if (!soldByPound) {
      if (frozen) return;
      const flat = base + (hasAttachedFlavours ? 0 : flavourAdditional);
      onPatch({
        unitPrice: (applyFactor(flat, factor) + addonsDelta).toFixed(0),
        sizeGrams: "",
        sizeLabel: "",
        customPounds: "",
        cakeSizeId: "",
      });
      return;
    }

    const named = cakeSizes.find((s) => s.id === item.cakeSizeId);
    const parsedPounds = named ? named.grams / 500 : parseCustomPounds(item.customPounds);
    if (parsedPounds == null) return;
    const grams = named ? named.grams : customPoundsToGrams(parsedPounds);
    if (!isGramsWithinBounds(grams, productDetail.minGrams, productDetail.maxGrams)) return;

    const computed = computeCakeUnitPrice(base, grams, flavourAdditional, hasAttachedFlavours);
    onPatch({
      ...(frozen ? {} : { unitPrice: (applyFactor(computed, factor) + addonsDelta).toFixed(0) }),
      sizeGrams: String(grams),
      sizeLabel: named ? named.label : formatCustomPoundLabel(parsedPounds),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isCakeConfigurator,
    soldByPound,
    item.customPounds,
    item.cakeSizeId,
    item.flavourId,
    item.addonSelections.join("|"),
    productDetail,
    hasAttachedFlavours,
    cakeSizes,
  ]);

  useEffect(() => {
    if (!isPizza || !productDetail) return;
    const sizePrice = pickedSize ? Number(pickedSize.price) : 0;
    const crustDelta = pickedCrust ? Number(pickedCrust.price) : 0;
    const toppingsDelta = pickedToppingsFull.reduce((s, t) => s + Number(t.priceDelta), 0);
    const addonsDelta = allAddons
      .filter((a) => item.addonSelections.includes(a.id))
      .reduce((s, a) => s + Number(a.priceDelta), 0);
    const computed =
      applyFactor(sizePrice, factor) +
      applyFactor(crustDelta, factor) +
      toppingsDelta +
      addonsDelta;
    const patch: Partial<OrderItemDraft> = frozen ? {} : { unitPrice: computed.toFixed(0) };
    if (pickedSize) patch.sizeLabel = pickedSize.label;
    if (pickedCrust) patch.crustLabel = pickedCrust.label;
    else if (!frozen) patch.crustLabel = "";
    if (Object.keys(patch).length) onPatch(patch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isPizza,
    item.sizeOptionId,
    item.crustOptionId,
    item.toppingSelections.join("|"),
    item.addonSelections.join("|"),
  ]);

  // Custom cake — sync size label/grams from a named size or typed pounds.
  useEffect(() => {
    if (!isCustomCake) return;

    const named = cakeSizes.find((s) => s.id === item.cakeSizeId);
    if (named) {
      const grams = String(named.grams);
      if (item.sizeLabel === named.label && item.sizeGrams === grams) return;
      onPatch({ sizeLabel: named.label, sizeGrams: grams });
      return;
    }
    const parsedPounds = parseCustomPounds(item.customPounds);
    if (parsedPounds == null) return;
    const grams = customPoundsToGrams(parsedPounds);
    const label = formatCustomPoundLabel(parsedPounds);
    if (item.sizeLabel === label && item.sizeGrams === String(grams)) return;
    onPatch({
      sizeLabel: label,
      sizeGrams: String(grams),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCustomCake, item.customPounds, item.cakeSizeId, cakeSizes]);

  // Default 1 lb (or the 1-pound named size) for a custom cake.
  useEffect(() => {
    if (!isCustomCake) return;
    if (item.customPounds.trim() || item.cakeSizeId) return;
    const oneLb = customCakeSizes.find((s) => s.grams === 500);
    if (oneLb) {
      onPatch({
        cakeSizeId: oneLb.id,
        customPounds: gramsToPoundsInput(oneLb.grams),
        sizeGrams: String(oneLb.grams),
        sizeLabel: oneLb.label,
      });
      return;
    }
    onPatch({ customPounds: "1", cakeSizeId: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCustomCake, customCakeSizes.length]);

  // Map 150g / 200g (old 0.3 lb / 0.4 lb) onto Bento / Mini when those sizes exist.
  useEffect(() => {
    if (!soldByPound && !isCustomCake) return;
    const pool = isCustomCake ? customCakeSizes : catalogCakeSizes;
    if (pool.length === 0) return;
    if (item.cakeSizeId === CAKE_SIZE_OTHER) return;
    if (item.cakeSizeId && pool.some((s) => s.id === item.cakeSizeId)) return;
    const fromLabel = item.sizeGrams.trim() ? Number(item.sizeGrams) : NaN;
    const parsedPounds = parseCustomPounds(item.customPounds);
    const grams = Number.isFinite(fromLabel)
      ? fromLabel
      : parsedPounds != null
        ? customPoundsToGrams(parsedPounds)
        : null;
    const match = matchCakeSizeByGrams(pool, grams);
    if (!match) return;
    onPatch({
      cakeSizeId: match.id,
      sizeLabel: match.label,
      sizeGrams: String(match.grams),
      customPounds: gramsToPoundsInput(match.grams),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    soldByPound,
    isCustomCake,
    catalogCakeSizes,
    customCakeSizes,
    item.sizeGrams,
    item.cakeSizeId,
  ]);

  // Custom pizza — sync size label from preset or free text.
  useEffect(() => {
    if (!isCustomPizza || !item.expanded) return;

    const custom = item.customPizzaSize.trim();
    if (custom) {
      onPatch({ sizeLabel: custom });
      return;
    }

    if (item.sizeOptionId) {
      onPatch({
        sizeLabel: pizzaSizeLabelForKey(pizzaSizePresets, item.sizeOptionId),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCustomPizza, item.expanded, item.customPizzaSize, item.sizeOptionId]);

  useEffect(() => {
    if (!isCustomPizza || !item.expanded) return;
    if (item.sizeOptionId || item.customPizzaSize.trim() || item.sizeLabel.trim() || frozen) return;
    if (pizzaSizePresets.length === 0) return;
    const first = pizzaSizePresets[0];
    onPatch({ sizeOptionId: first.key, sizeLabel: first.label });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCustomPizza, item.expanded, pizzaSizePresets]);

  useEffect(() => {
    if (!isCustomPizza || !item.crustOptionId) return;
    const crust = pizzaCrustPresets.find((c) => c.id === item.crustOptionId);
    if (crust && item.crustLabel !== crust.label) {
      onPatch({ crustLabel: crust.label });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCustomPizza, item.crustOptionId, pizzaCrustPresets]);

  const toggleTopping = (id: string) => {
    const isOn = item.toppingSelections.includes(id);
    const topping = allToppings.find((t) => t.id === id);
    const delta = topping ? Number(topping.priceDelta) : 0;
    const next = isOn
      ? item.toppingSelections.filter((x) => x !== id)
      : [...item.toppingSelections, id];

    if (isCustomPizza) {
      const priceAdjust = isOn ? -delta : delta;
      userPatch({
        toppingSelections: next,
        unitPrice: Math.max(0, Number(item.unitPrice || 0) + priceAdjust).toFixed(0),
      });
      return;
    }

    userPatch({ toppingSelections: next });
  };

  const toggleAddon = (id: string) => {
    const isOn = item.addonSelections.includes(id);
    const addon = allAddons.find((a) => a.id === id);
    const delta = addon ? Number(addon.priceDelta) : 0;
    const next = isOn
      ? item.addonSelections.filter((x) => x !== id)
      : [...item.addonSelections, id];
    const priceIsManual = item.kind === "CUSTOM" || (!isPizza && !isCakeConfigurator);
    if (priceIsManual) {
      const priceAdjust = isOn ? -delta : delta;
      userPatch({
        addonSelections: next,
        unitPrice: Math.max(0, Number(item.unitPrice || 0) + priceAdjust).toFixed(0),
      });
      return;
    }
    userPatch({ addonSelections: next });
  };

  const cakeBasePrice = productDetail ? Number(productDetail.basePrice) : 0;
  const pickedCakeFlavour = pickerFlavours.find((f) => f.id === item.flavourId);
  const cakeFlavourAdditional = pickedCakeFlavour ? Number(pickedCakeFlavour.additionalAmount) : 0;
  const parsedCustomPounds = parseCustomPounds(item.customPounds);
  const customGrams = parsedCustomPounds != null ? customPoundsToGrams(parsedCustomPounds) : null;
  const customOutOfRange =
    customGrams != null &&
    productDetail != null &&
    !isGramsWithinBounds(customGrams, productDetail.minGrams, productDetail.maxGrams);
  const customPreviewPrice =
    soldByPound && customGrams != null && !customOutOfRange
      ? computeCakeUnitPrice(cakeBasePrice, customGrams, cakeFlavourAdditional, hasAttachedFlavours)
      : null;

  const pickedAddonsDelta = allAddons
    .filter((a) => item.addonSelections.includes(a.id))
    .reduce((s, a) => s + Number(a.priceDelta), 0);
  const originalUnitPrice = (() => {
    if (!factor || !productDetail) return null;
    if (isPizza) {
      const toppings = pickedToppingsFull.reduce((s, t) => s + Number(t.priceDelta), 0);
      return (
        (pickedSize ? Number(pickedSize.price) : 0) +
        (pickedCrust ? Number(pickedCrust.price) : 0) +
        toppings +
        pickedAddonsDelta
      );
    }
    if (isCakeConfigurator && !soldByPound) {
      return (
        Number(productDetail.basePrice) +
        (hasAttachedFlavours ? 0 : cakeFlavourAdditional) +
        pickedAddonsDelta
      );
    }
    if (isCakeConfigurator) {
      return customPreviewPrice != null ? customPreviewPrice + pickedAddonsDelta : null;
    }
    if (hasFixedSkus) {
      const sku = fixedSkus.find((v) => v.id === item.variantId);
      return sku ? sku.price + pickedAddonsDelta : null;
    }
    if (hasOptionGroupSize) {
      const picked = sizeOptions.find((o) => o.id === item.sizeOptionId);
      return picked
        ? optionUnitPrice(Number(productDetail.basePrice), picked, sizePriceMode) +
            pickedAddonsDelta
        : null;
    }
    return Number(productDetail.basePrice) + pickedAddonsDelta;
  })();
  const unitPriceNum = Number(item.unitPrice);
  const showWasHint =
    originalUnitPrice != null && item.unitPrice !== "" && unitPriceNum < originalUnitPrice;

  const showCustomDetails = item.kind === "CUSTOM";
  const displayName =
    item.productName.trim() ||
    selectedProduct?.name ||
    (item.kind === "CATALOG" ? "Pick a product" : "Untitled");
  const qtyNum = Number(item.qty) || 1;
  const unitNum = Number(item.unitPrice) || 0;
  const lineTotal = unitNum * qtyNum;
  const flavourName = pickedCakeFlavour?.name || item.customFlavour.trim() || "";
  const composedInstructions = mergeInstructions(
    composeLineNotes(item, allToppings, allAddons),
    item.instructions,
  );
  const glance = itemGlanceBits(item, {
    poundsLabel:
      (isCustomCake || soldByPound) && item.sizeLabel.trim()
        ? item.sizeLabel.trim()
        : isCustomCake || soldByPound || !!productDetail?.sellByPound
          ? formatCustomPoundLabel(parsedCustomPounds ?? 1)
          : parsedCustomPounds != null
            ? formatCustomPoundLabel(parsedCustomPounds)
            : customGrams != null
              ? formatCustomPoundLabel(customGrams / 500)
              : pickedSize?.weightGrams
                ? formatCustomPoundLabel(pickedSize.weightGrams / 500)
                : "",
    pizzaInches:
      inchesFromSizeOption(pickedSize) ||
      inchesFromSizeOption(pizzaSizePresets.find((s) => s.key === item.sizeOptionId)) ||
      inchesFromSizeOption({
        label: item.sizeLabel || item.customPizzaSize,
        key: item.sizeOptionId,
      }),
    pizzaSizeLabel:
      isPizza || isCustomPizza
        ? pickedSize?.label ||
          item.sizeLabel.trim() ||
          item.customPizzaSize.trim() ||
          pizzaSizeLabelForKey(pizzaSizePresets, item.sizeOptionId)
        : "",
  });

  const applyNamedCakeSize = (size: { id: string; grams: number; label: string }) =>
    userPatch({
      cakeSizeId: size.id,
      customPounds: gramsToPoundsInput(size.grams),
      sizeGrams: String(size.grams),
      sizeLabel: size.label,
    });
  const applyOtherPounds = (pounds: string) =>
    userPatch({ cakeSizeId: CAKE_SIZE_OTHER, customPounds: pounds });

  const changeCustomTemplate = (template: OrderItemDraft["customTemplate"]) =>
    userPatch({
      customTemplate: template,
      cakeSizeId: "",
      customPounds: template === "CAKE" ? item.customPounds || "1" : "",
      customPizzaSize: "",
      flavourId: "",
      customFlavour: "",
      messageOnCake: template === "CAKE" ? item.messageOnCake : "",
      sizeLabel: "",
      sizeGrams: "",
      sizeOptionId: "",
      crustOptionId: "",
      crustLabel: "",
      toppingSelections: [],
      addonSelections: [],
    });
  // Cakes take pounds and "other" items a size in the first row; pizza sizes live under details.
  const customMeasure =
    item.kind !== "CUSTOM" ? null : isCustomCake ? "POUNDS" : isCustomPizza ? null : "SIZE";
  const productImage =
    item.kind === "CATALOG" && item.productId
      ? (selectedProduct?.images[0] ?? productDetail?.images?.[0] ?? null)
      : null;
  const summaryImages = [...(productImage ? [productImage] : []), ...item.keptImageUrls].filter(
    (url, i, all) => all.indexOf(url) === i,
  );

  if (isExtraChargeItem(item)) {
    const reason = item.description.trim();
    const charge = Number(item.unitPrice) || 0;
    if (!item.expanded) {
      return (
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
          <div className="flex items-start gap-2">
            <button
              type="button"
              onClick={() => onPatch({ expanded: true })}
              className="min-w-0 flex-1 text-left"
            >
              <p className="text-sm leading-snug font-medium text-slate-900">
                Extra charge
                <span className="ml-1.5 text-[11px] font-normal text-slate-400">#{index + 1}</span>
              </p>
              {reason ? (
                <p className="mt-0.5 text-[12px] leading-snug break-words text-slate-600">
                  {reason}
                </p>
              ) : (
                <p className="mt-0.5 text-[12px] text-slate-400">Add a reason</p>
              )}
            </button>
            <p className="shrink-0 pt-0.5 text-sm font-semibold text-slate-900 tabular-nums">
              {charge > 0 ? `₹${charge.toFixed(charge % 1 ? 2 : 0)}` : "—"}
            </p>
            <div className="-mr-1 flex">
              <button
                type="button"
                onClick={() => onPatch({ expanded: true })}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-700"
                aria-label="Edit extra charge"
                title="Edit extra charge"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onRemove}
                disabled={!canRemove}
                className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                aria-label="Remove extra charge"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">
            Extra charge
          </span>
          <button
            type="button"
            onClick={() => onPatch({ expanded: false })}
            className="hover:bg-brand-50 inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-700"
          >
            <Check className="h-3.5 w-3.5" />
            Done
          </button>
          <button
            type="button"
            onClick={onRemove}
            disabled={!canRemove}
            className="-my-1 shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
            aria-label="Remove extra charge"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
          <Field label="Reason">
            <input
              value={item.description}
              onChange={(e) => onPatch({ description: e.target.value })}
              placeholder="e.g. packing, late night"
              className={inputClass}
            />
          </Field>
          <Field label="Charge" required>
            <input
              type="text"
              inputMode="decimal"
              value={item.unitPrice}
              onChange={(e) => onPatch({ unitPrice: e.target.value.replace(/[^\d.]/g, "") })}
              placeholder="0"
              className={cn(inputClass, "px-2")}
            />
          </Field>
        </div>
      </div>
    );
  }

  if (!item.expanded) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
        <OrderItemSummary
          item={{
            name: displayName,
            qty: qtyNum,
            imageUrls: summaryImages,
            sizeLine: glance.sizeBits.join(" · ") || undefined,
            flavour: flavourName || undefined,
            description: item.description.trim() || undefined,
            messageOnCake: item.messageOnCake,
            instructions: composedInstructions,
            unitPrice: unitNum,
            lineTotal,
          }}
          index={index}
          onActivate={() => onPatch({ expanded: true })}
          actions={
            <div className="-mr-1 flex">
              <button
                type="button"
                onClick={() => onPatch({ expanded: true })}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-700"
                aria-label={`Edit ${displayName}`}
                title="Edit item"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onRemove}
                disabled={!canRemove}
                className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                aria-label="Remove item"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          }
          footer={footer}
        />
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium tracking-wide uppercase",
            item.kind === "CATALOG" ? "bg-sky-100 text-sky-700" : "bg-brand-100 text-brand-700",
          )}
        >
          {item.kind === "CATALOG" ? (
            <Package className="h-3 w-3" />
          ) : (
            <Sparkles className="h-3 w-3" />
          )}
          {item.kind === "CATALOG" ? "Catalog" : "Custom"}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">
          {item.productName.trim() || selectedProduct?.name || `Item #${index + 1}`}
        </span>
        <button
          type="button"
          onClick={() => onPatch({ expanded: false })}
          className="hover:bg-brand-50 inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-700"
        >
          <Check className="h-3.5 w-3.5" />
          Done
        </button>
        <button
          type="button"
          onClick={onRemove}
          disabled={!canRemove}
          className="-my-1 shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400"
          aria-label="Remove item"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {hasOrderItemExtras({
        messageOnCake: item.messageOnCake,
        instructions: composedInstructions,
      }) && (
        <OrderItemExtras
          className="mt-3"
          messageOnCake={item.messageOnCake}
          instructions={composedInstructions}
        />
      )}

      <div>
        {item.kind === "CUSTOM" && (
          <div className="mt-3">
            <p className="mb-1 text-xs font-medium text-slate-700">Reference photos</p>
            <RefImagesPicker
              keptUrls={item.keptImageUrls}
              files={item.refFiles}
              onChange={(keptImageUrls, refFiles) => onPatch({ keptImageUrls, refFiles })}
            />
            <SuggestCopyButton
              className="mt-2"
              kind="itemCopy"
              label="Suggest item details"
              image={item.refFiles[0] ?? item.keptImageUrls[0] ?? null}
              current={{ name: item.productName, description: item.description }}
              context={{
                flavour:
                  item.customFlavour.trim() ||
                  flavours.find((f) => f.id === item.flavourId)?.name ||
                  "",
                size:
                  item.sizeLabel.trim() ||
                  (item.customPounds.trim() ? `${item.customPounds} lb` : ""),
                extra: TEMPLATE_LABEL[item.customTemplate],
              }}
              onPickName={(productName) => onPatch({ productName })}
              onFill={(bundle) => {
                if (bundle.description) {
                  onPatch({ description: bundle.description, expanded: true });
                }
              }}
            />
          </div>
        )}

        {item.kind === "CATALOG" && (
          <div className="mt-3 space-y-3">
            <div className="flex items-end gap-2 sm:gap-3">
              {productImage && (
                <ImageLightboxThumb
                  src={productImage}
                  alt={selectedProduct?.name ?? "Product"}
                  className="h-16 w-16 rounded-lg border border-slate-200 bg-white"
                />
              )}
              <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 sm:gap-3">
                <Field label="Category">
                  <SearchableSelect
                    value={item.catalogCategoryId}
                    onChange={(catalogCategoryId) => {
                      const keepProduct =
                        !item.productId ||
                        catalogPicker.inCategory(item.productId, catalogCategoryId);
                      onPatch(
                        keepProduct
                          ? { catalogCategoryId }
                          : { catalogCategoryId, productId: "", ...resetCatalogProductPick() },
                      );
                    }}
                    searchPlaceholder="Search categories…"
                    placeholder="All categories"
                    options={catalogPicker.categoryOptions}
                  />
                </Field>
                <Field label="Product" required>
                  <SearchableSelect
                    value={item.productId}
                    onChange={(productId) => userPatch({ productId, ...resetCatalogProductPick() })}
                    searchPlaceholder="Search products…"
                    placeholder="— Pick product —"
                    options={catalogPicker.productOptions(item.catalogCategoryId)}
                  />
                </Field>
              </div>
            </div>

            {item.productId && productDetail && hasFixedSkus && (
              <Field label="Variant (SKU)" required>
                <SearchableSelect
                  value={item.variantId}
                  onChange={(variantId) => userPatch({ variantId })}
                  searchPlaceholder="Search SKUs…"
                  allowEmpty={false}
                  placeholder="— Pick SKU —"
                  options={fixedSkus.map((v) => ({
                    value: v.id,
                    label: `${v.label} · ${priceLabel(v.price, factor)}`,
                    keywords: `${v.label} ${v.sku}`,
                  }))}
                />
              </Field>
            )}

            {item.productId && productDetail && hasOptionGroupSize && (
              <Field label={sizeGroup?.label ?? "Size"} required hint="From product option groups">
                <SearchableSelect
                  value={item.sizeOptionId}
                  onChange={(sizeOptionId) => userPatch({ sizeOptionId })}
                  searchPlaceholder="Search sizes…"
                  allowEmpty={false}
                  placeholder="— Pick size —"
                  options={sizeOptions.map((o) => ({
                    value: o.id!,
                    label: `${o.label} · ${priceLabel(
                      optionUnitPrice(Number(productDetail.basePrice), o, sizePriceMode),
                      factor,
                    )}`,
                    keywords: o.label,
                  }))}
                />
              </Field>
            )}
            <SuggestCopyButton
              kind="itemCopy"
              label="Suggest item details"
              image={productImage}
              current={{ name: item.productName, description: item.description }}
              context={{
                flavour: pickedCakeFlavour?.name || "",
                size: item.sizeLabel.trim(),
                extra: selectedProduct?.name ?? "",
              }}
              onPickName={(productName) => onPatch({ productName })}
              onFill={(bundle) => {
                if (bundle.description) onPatch({ description: bundle.description });
              }}
            />
          </div>
        )}

        <div
          className={cn(
            "mt-3 grid gap-x-2 gap-y-3",
            item.kind === "CATALOG"
              ? "grid-cols-1 sm:grid-cols-[minmax(0,1fr)_7rem_8rem]"
              : cn(
                  // Phones: category + name, then the numbers. From sm up it's one row.
                  "grid-cols-12",
                  customMeasure === "POUNDS"
                    ? "sm:grid-cols-[6.5rem_minmax(0,1fr)_4rem_8rem_8rem]"
                    : customMeasure === "SIZE"
                      ? "sm:grid-cols-[6.5rem_minmax(0,1fr)_9rem_6.5rem_8rem]"
                      : "sm:grid-cols-[6.5rem_minmax(0,1fr)_6.5rem_8rem]",
                ),
          )}
        >
          {item.kind === "CUSTOM" && (
            <Field label="Category" className={customSpan[4]}>
              <select
                value={item.customTemplate}
                onChange={(e) =>
                  changeCustomTemplate(e.target.value as OrderItemDraft["customTemplate"])
                }
                className={cn(selectClass, "pl-2.5")}
              >
                <option value="CAKE">Cake</option>
                <option value="PIZZA">Pizza</option>
                <option value="OTHER">Other</option>
              </select>
            </Field>
          )}
          <Field
            label="Name"
            required
            hint={
              item.kind === "CATALOG" ? "Overrides the product name if you type one" : undefined
            }
            className={item.kind === "CUSTOM" ? customSpan[8] : undefined}
          >
            <input
              value={item.productName}
              onChange={(e) => onPatch({ productName: e.target.value })}
              placeholder={
                item.kind === "CATALOG"
                  ? "Uses product name if blank"
                  : item.customTemplate === "PIZZA"
                    ? "e.g. Chicken BBQ pizza"
                    : item.customTemplate === "OTHER"
                      ? "Item name"
                      : "1 pound chocolate cake"
              }
              className={inputClass}
            />
          </Field>
          {customMeasure === "POUNDS" && (
            <CakeSizeField
              sizes={customCakeSizes}
              cakeSizeId={item.cakeSizeId}
              customPounds={item.customPounds}
              className={cn("min-w-0", customSpan[4])}
              poundsClassName={cn("min-w-0", customSpan[3])}
              onPickNamed={applyNamedCakeSize}
              onOtherPounds={applyOtherPounds}
            />
          )}
          {customMeasure === "SIZE" && (
            <Field label="Size" className={customSpan[4]}>
              <input
                value={item.sizeLabel}
                onChange={(e) => onPatch({ sizeLabel: e.target.value, sizeGrams: "" })}
                placeholder="e.g. 500ml"
                className={cn(inputClass, "px-2")}
              />
            </Field>
          )}
          {item.kind === "CATALOG" ? (
            <div className="grid min-w-0 grid-cols-2 gap-2 sm:contents">
              <Field label="Price" required className="min-w-0">
                <input
                  type="text"
                  inputMode="decimal"
                  value={item.unitPrice}
                  onChange={(e) => onPatch({ unitPrice: e.target.value.replace(/[^\d.]/g, "") })}
                  placeholder="500"
                  disabled={autoPriced && !frozen}
                  title={autoPriced ? "Worked out from the product options" : undefined}
                  className={cn(inputClass, "px-2", autoPriced && "bg-slate-100 text-slate-600")}
                />
              </Field>
              <Field label="Qty" required className="min-w-0">
                <QtyStepper
                  value={Number(item.qty) || 1}
                  onChange={(qty) => onPatch({ qty: String(qty) })}
                />
              </Field>
            </div>
          ) : (
            <>
              <Field
                label="Price"
                required
                className={
                  customSpan[customMeasure === "POUNDS" ? 5 : customMeasure === "SIZE" ? 4 : 8]
                }
              >
                <input
                  type="text"
                  inputMode="decimal"
                  value={item.unitPrice}
                  onChange={(e) => onPatch({ unitPrice: e.target.value.replace(/[^\d.]/g, "") })}
                  placeholder="500"
                  disabled={autoPriced && !frozen}
                  title={autoPriced ? "Worked out from the product options" : undefined}
                  className={cn(inputClass, "px-2", autoPriced && "bg-slate-100 text-slate-600")}
                />
              </Field>
              <Field label="Qty" required className={cn("min-w-0", customSpan[4])}>
                <QtyStepper
                  value={Number(item.qty) || 1}
                  onChange={(qty) => onPatch({ qty: String(qty) })}
                />
              </Field>
            </>
          )}
        </div>
        {showWasHint && (
          <p className="mt-1 text-[11px] text-slate-500">
            <Price
              prefix="Discounted"
              amount={unitPriceNum}
              original={originalUnitPrice}
              showBadge
            />
          </p>
        )}

        {isCakeConfigurator && productDetail && (
          <div
            className={cn(
              "mt-3 grid gap-x-2 gap-y-3 sm:gap-2",
              soldByPound
                ? item.cakeSizeId && item.cakeSizeId !== CAKE_SIZE_OTHER
                  ? "grid-cols-[minmax(8rem,1fr)_minmax(0,1fr)] sm:grid-cols-[9rem_minmax(9rem,1fr)_minmax(14rem,1.8fr)]"
                  : "grid-cols-[minmax(8rem,1fr)_5.5rem_minmax(0,1fr)] sm:grid-cols-[9rem_5.5rem_minmax(9rem,1fr)_minmax(14rem,1.8fr)]"
                : "grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:grid-cols-[minmax(9rem,1fr)_minmax(14rem,1.8fr)]",
            )}
          >
            {soldByPound && (
              <CakeSizeField
                sizes={catalogCakeSizes}
                cakeSizeId={item.cakeSizeId}
                customPounds={item.customPounds}
                minGrams={productDetail.minGrams}
                maxGrams={productDetail.maxGrams}
                error={
                  customOutOfRange
                    ? `Between ${productDetail.minGrams != null ? (productDetail.minGrams / 500).toFixed(1) : "0.1"}–${productDetail.maxGrams != null ? (productDetail.maxGrams / 500).toFixed(1) : "any"} lb`
                    : undefined
                }
                onPickNamed={applyNamedCakeSize}
                onOtherPounds={applyOtherPounds}
              />
            )}
            {pickerFlavours.length > 0 ? (
              <Field label="Flavour" required={!hasAttachedFlavours}>
                <SearchableSelect
                  value={item.flavourId}
                  onChange={(flavourId) => userPatch({ flavourId })}
                  searchPlaceholder="Search flavours…"
                  allowEmpty={hasAttachedFlavours}
                  placeholder="— Pick flavour —"
                  options={pickerFlavours.map((f) => {
                    const delta = Number(f.additionalAmount);
                    return {
                      value: f.id,
                      label: hasAttachedFlavours
                        ? f.name
                        : delta > 0
                          ? `${f.name} (+${formatINR(applyFactor(delta, factor))}${soldByPound ? "/lb" : ""})`
                          : f.name,
                      keywords: f.name,
                    };
                  })}
                />
              </Field>
            ) : (
              soldByPound && <div />
            )}
            <Field
              label="Message on cake"
              className={
                soldByPound
                  ? "col-span-2 sm:col-span-1"
                  : pickerFlavours.length > 0
                    ? undefined
                    : "col-span-2"
              }
            >
              <input
                value={item.messageOnCake}
                onChange={(e) => onPatch({ messageOnCake: e.target.value })}
                placeholder="Happy Birthday Aarav"
                className={inputClass}
              />
            </Field>
            {customPreviewPrice != null && (
              <p className="col-span-2 -mt-1 text-[11px] text-slate-500 sm:col-span-3">
                {formatINR(applyFactor(cakeBasePrice, factor))}/lb
                {factor ? ` (was ${formatINR(cakeBasePrice)})` : ""}
                {customGrams != null ? ` · ${customGrams}g` : ""}
                {hasAttachedFlavours ? " · flavour in recipe" : ""}
              </p>
            )}
          </div>
        )}

        {isPizza && productDetail && (
          <div className="mt-3 space-y-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(9rem,14rem)_minmax(8rem,1fr)]">
              {sizeOptions.length > 0 && (
                <Field label="Size" required>
                  <SearchableSelect
                    value={item.sizeOptionId}
                    onChange={(sizeOptionId) => userPatch({ sizeOptionId })}
                    searchPlaceholder="Search sizes…"
                    allowEmpty={false}
                    placeholder="— Pick size —"
                    options={sizeOptions.map((o) => ({
                      value: o.id!,
                      label: `${o.label} · ${priceLabel(
                        optionUnitPrice(Number(productDetail.basePrice), o, sizePriceMode),
                        factor,
                      )}`,
                      keywords: o.label,
                    }))}
                  />
                </Field>
              )}
              {crustOptions.length > 0 && (
                <Field label="Crust">
                  <select
                    value={item.crustOptionId}
                    onChange={(e) => userPatch({ crustOptionId: e.target.value })}
                    className={selectClass}
                  >
                    {crustOptions.map((o) => {
                      const delta = Number(o.price);
                      return (
                        <option key={o.id} value={o.id}>
                          {o.label}
                          {delta === 0 ? "" : ` (+${priceLabel(delta, factor)})`}
                        </option>
                      );
                    })}
                  </select>
                </Field>
              )}
            </div>
            {availToppings.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] font-medium text-slate-500">Toppings</p>
                <div className="flex flex-wrap gap-1.5">
                  {availToppings.map((t) => {
                    const on = item.toppingSelections.includes(t.id);
                    const delta = Number(t.priceDelta);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleTopping(t.id)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-xs font-medium transition",
                          on
                            ? "border-brand-500 bg-brand-100 text-brand-700"
                            : "hover:border-brand-300 border-slate-200 bg-white text-slate-600",
                        )}
                      >
                        {t.name}
                        {delta > 0 && (
                          <span className="ml-1 text-slate-500">+₹{delta.toFixed(0)}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {availCondiments.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] font-medium text-slate-500">Condiments</p>
                <div className="flex flex-wrap gap-1.5">
                  {availCondiments.map((t) => {
                    const on = item.toppingSelections.includes(t.id);
                    const delta = Number(t.priceDelta);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleTopping(t.id)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-xs font-medium transition",
                          on
                            ? "border-brand-500 bg-brand-100 text-brand-700"
                            : "hover:border-brand-300 border-slate-200 bg-white text-slate-600",
                        )}
                      >
                        {t.name}
                        {delta > 0 && (
                          <span className="ml-1 text-slate-500">+₹{delta.toFixed(0)}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {item.kind === "CATALOG" && isCakeCatalog && catalogAddons.length > 0 && (
          <div className="mt-3">
            <AddonsPanel
              key={item.productId}
              addons={catalogAddons}
              selected={item.addonSelections}
              onToggle={toggleAddon}
            />
          </div>
        )}

        {showCustomDetails && (
          <div className="mt-3 space-y-3">
            {isCustomCake ? (
              <>
                <div className="grid grid-cols-2 gap-x-2 gap-y-3 sm:grid-cols-[minmax(9rem,1fr)_minmax(8rem,0.8fr)_minmax(10rem,1.4fr)]">
                  {flavours.length > 0 ? (
                    <Field label="Flavour">
                      <SearchableSelect
                        value={item.flavourId}
                        onChange={(flavourId) =>
                          userPatch({
                            flavourId,
                            customFlavour: flavourId ? "" : item.customFlavour,
                          })
                        }
                        searchPlaceholder="Search flavours…"
                        allowEmpty
                        placeholder="— Pick flavour —"
                        options={flavours.map((f) => {
                          const delta = Number(f.additionalAmount);
                          return {
                            value: f.id,
                            label: delta > 0 ? `${f.name} (+₹${delta.toFixed(0)}/lb)` : f.name,
                            keywords: f.name,
                          };
                        })}
                      />
                    </Field>
                  ) : (
                    <div />
                  )}
                  <Field label="Custom flavour">
                    <input
                      value={item.customFlavour}
                      onChange={(e) =>
                        userPatch({
                          customFlavour: e.target.value,
                          flavourId: e.target.value.trim() ? "" : item.flavourId,
                        })
                      }
                      placeholder="Not in list?"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Message on cake" className="col-span-2 sm:col-span-1">
                    <input
                      value={item.messageOnCake}
                      onChange={(e) => onPatch({ messageOnCake: e.target.value })}
                      placeholder="Happy Birthday Aarav"
                      className={inputClass}
                    />
                  </Field>
                </div>
              </>
            ) : isCustomPizza ? (
              <>
                <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-2 gap-y-3 sm:grid-cols-[minmax(8rem,11rem)_minmax(7rem,9rem)_minmax(8rem,11rem)]">
                  {pizzaSizePresets.length > 0 ? (
                    <Field label="Size" required={!item.customPizzaSize.trim()}>
                      <SearchableSelect
                        value={item.customPizzaSize.trim() ? "" : item.sizeOptionId}
                        onChange={(sizeKey) =>
                          userPatch({
                            sizeOptionId: sizeKey,
                            customPizzaSize: "",
                            sizeLabel: pizzaSizeLabelForKey(pizzaSizePresets, sizeKey),
                          })
                        }
                        searchPlaceholder="Search sizes…"
                        allowEmpty
                        placeholder={
                          item.customPizzaSize.trim()
                            ? item.customPizzaSize.trim()
                            : "— Pick size —"
                        }
                        options={pizzaSizePresets.map((s) => ({
                          value: s.key,
                          label: s.label,
                          keywords: s.label,
                        }))}
                      />
                    </Field>
                  ) : (
                    <div />
                  )}
                  <Field label="Custom size">
                    <input
                      value={item.customPizzaSize}
                      onChange={(e) =>
                        userPatch({
                          customPizzaSize: e.target.value,
                          sizeOptionId: e.target.value.trim() ? "" : item.sizeOptionId,
                          sizeLabel: e.target.value.trim() || item.sizeLabel,
                        })
                      }
                      placeholder="e.g. 7 inch"
                      className={inputClass}
                    />
                  </Field>
                  {pizzaCrustPresets.length > 0 ? (
                    <Field label="Crust">
                      <select
                        value={item.crustOptionId}
                        onChange={(e) => {
                          const crust = pizzaCrustPresets.find((c) => c.id === e.target.value);
                          userPatch({
                            crustOptionId: e.target.value,
                            crustLabel: crust?.label ?? "",
                          });
                        }}
                        className={selectClass}
                      >
                        <option value="">— Optional —</option>
                        {pizzaCrustPresets.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  ) : (
                    <div />
                  )}
                </div>
                {(customPizzaToppings.length > 0 || customPizzaCondiments.length > 0) && (
                  <div className="space-y-2">
                    {customPizzaToppings.length > 0 && (
                      <div>
                        <p className="mb-1 text-[11px] font-medium text-slate-500">Toppings</p>
                        <div className="flex flex-wrap gap-1.5">
                          {customPizzaToppings.map((t) => {
                            const on = item.toppingSelections.includes(t.id);
                            const delta = Number(t.priceDelta);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => toggleTopping(t.id)}
                                className={cn(
                                  "rounded-full border px-2.5 py-1 text-xs font-medium transition",
                                  on
                                    ? "border-brand-500 bg-brand-100 text-brand-700"
                                    : "hover:border-brand-300 border-slate-200 bg-white text-slate-600",
                                )}
                              >
                                {t.name}
                                {delta > 0 && (
                                  <span className="ml-1 text-slate-500">+₹{delta.toFixed(0)}</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {customPizzaCondiments.length > 0 && (
                      <div>
                        <p className="mb-1 text-[11px] font-medium text-slate-500">Condiments</p>
                        <div className="flex flex-wrap gap-1.5">
                          {customPizzaCondiments.map((t) => {
                            const on = item.toppingSelections.includes(t.id);
                            const delta = Number(t.priceDelta);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => toggleTopping(t.id)}
                                className={cn(
                                  "rounded-full border px-2.5 py-1 text-xs font-medium transition",
                                  on
                                    ? "border-brand-500 bg-brand-100 text-brand-700"
                                    : "hover:border-brand-300 border-slate-200 bg-white text-slate-600",
                                )}
                              >
                                {t.name}
                                {delta > 0 && (
                                  <span className="ml-1 text-slate-500">+₹{delta.toFixed(0)}</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-start">
              <Field label="Description (optional)">
                <textarea
                  value={item.description}
                  onChange={(e) => onPatch({ description: e.target.value })}
                  rows={2}
                  maxLength={1000}
                  placeholder={
                    isCustomPizza
                      ? "e.g. half veg, half paneer"
                      : isCustomCake
                        ? "e.g. 2-tier fondant, gold drip"
                        : "e.g. Gift hamper: 6 cupcakes, 1 candle, chocolates…"
                  }
                  className={cn(inputClass, "resize-y")}
                />
              </Field>

              <Field label="Instructions">
                <input
                  value={item.instructions}
                  onChange={(e) => onPatch({ instructions: e.target.value })}
                  placeholder={
                    isCustomPizza
                      ? "Well done, light cheese…"
                      : isCustomCake
                        ? "Extra frosting, no nuts…"
                        : "Any special notes…"
                  }
                  className={inputClass}
                />
              </Field>
            </div>
          </div>
        )}

        {item.kind === "CUSTOM" && isCustomCake && (
          <div className="mt-3">
            {customAddons.length > 0 ? (
              <AddonsPanel
                key={item.customTemplate}
                addons={customAddons}
                selected={item.addonSelections}
                onToggle={toggleAddon}
                hint={`Add-ons for the ${TEMPLATE_LABEL[item.customTemplate]} category`}
              />
            ) : (
              item.expanded &&
              allAddons.some((a) => a.isActive) && (
                <p className="text-[11px] text-slate-400">
                  No add-ons for {TEMPLATE_LABEL[item.customTemplate]} items yet — tick{" "}
                  {TEMPLATE_LABEL[item.customTemplate]} under &ldquo;Offline custom items&rdquo; on
                  the Add-ons page.
                </p>
              )
            )}
          </div>
        )}

        {item.kind === "CUSTOM" && mode !== "edit" && shopCategoryOptions && (
          <div
            className={cn(
              "mt-3 rounded-lg border px-3 py-2 transition",
              item.saveToCatalog
                ? "border-emerald-200 bg-emerald-50/60"
                : "border-dashed border-slate-200",
            )}
          >
            <label className="flex cursor-pointer items-start gap-2">
              <input
                type="checkbox"
                checked={item.saveToCatalog}
                onChange={(e) => onPatch({ saveToCatalog: e.target.checked })}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-brand-600 focus:ring-brand-500/20"
              />
              <span className="min-w-0 text-xs">
                <span className="flex items-center gap-1 font-medium text-slate-700">
                  <PackagePlus className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  Also add to product list
                </span>
                <span className="block text-slate-500">
                  Saved hidden when the order is placed, with this name, price, photo and
                  description. Switch it on in Products after a check.
                </span>
              </span>
            </label>
            {item.saveToCatalog && (
              <Field
                label="Shop category"
                required
                error={item.saveCategoryId ? undefined : "Pick where it goes in the shop"}
                className="mt-2 sm:max-w-sm"
              >
                <SearchableSelect
                  value={item.saveCategoryId}
                  onChange={(saveCategoryId) => onPatch({ saveCategoryId })}
                  searchPlaceholder="Search categories…"
                  allowEmpty={false}
                  placeholder="— Pick category —"
                  options={shopCategoryOptions}
                />
              </Field>
            )}
          </div>
        )}
        {footer ? <div className="mt-3">{footer}</div> : null}
      </div>
    </div>
  );
}

/** Spans in the custom item's 12-column phone grid; every field is one column from sm up. */
const customSpan = {
  3: "col-span-3 sm:col-span-1",
  4: "col-span-4 sm:col-span-1",
  5: "col-span-5 sm:col-span-1",
  8: "col-span-8 sm:col-span-1",
  9: "col-span-9 sm:col-span-1",
} as const;

const TEMPLATE_LABEL: Record<OrderItemDraft["customTemplate"], string> = {
  CAKE: "Cake",
  PIZZA: "Pizza",
  OTHER: "Other",
};

function optionIdByLabel(options: Array<{ id?: string; label: string }>, label: string): string {
  const needle = label.trim().toLowerCase();
  if (!needle) return "";
  return options.find((o) => o.label.trim().toLowerCase() === needle)?.id ?? "";
}

function inchesFromSizeOption(
  opt: { key?: string; label?: string; diameterMm?: number | null } | undefined,
): string {
  if (!opt) return "";
  if (opt.diameterMm != null && opt.diameterMm > 0) {
    const inches = opt.diameterMm <= 24 ? opt.diameterMm : opt.diameterMm / 25.4;
    const rounded = Math.round(inches * 2) / 2;
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    return `${text} in`;
  }
  const key = opt.key?.trim() ?? "";
  const fromKey = key.match(/^(?:inch:)?(\d+(?:\.\d+)?)(?:in)?$/i);
  if (fromKey && /in/i.test(key)) return `${fromKey[1]} in`;
  const fromLabel = opt.label?.match(/(\d+(?:\.\d+)?)\s*(?:inch|inches|in|")/i);
  if (fromLabel) return `${fromLabel[1]} in`;
  return "";
}

function itemGlanceBits(
  item: OrderItemDraft,
  extras: {
    poundsLabel: string;
    pizzaInches: string;
    pizzaSizeLabel: string;
  },
): { sizeBits: string[] } {
  const sizeBits: string[] = [];
  const seen = new Set<string>();
  const pushSize = (value: string) => {
    const bit = value.trim();
    if (!bit || seen.has(bit.toLowerCase())) return;
    seen.add(bit.toLowerCase());
    sizeBits.push(bit);
  };

  if (item.kind === "CUSTOM") pushSize(TEMPLATE_LABEL[item.customTemplate]);
  pushSize(extras.poundsLabel);
  pushSize(extras.pizzaInches);
  if (extras.pizzaSizeLabel && extras.pizzaSizeLabel !== extras.pizzaInches) {
    const inchesNum = extras.pizzaInches.replace(/[^\d.]/g, "");
    const labelNum = extras.pizzaSizeLabel.replace(/[^\d.]/g, "");
    if (!inchesNum || labelNum !== inchesNum) pushSize(extras.pizzaSizeLabel);
  }
  const otherSize = item.sizeLabel.trim() || item.customPizzaSize.trim();
  if (
    otherSize &&
    otherSize !== extras.poundsLabel &&
    otherSize !== extras.pizzaInches &&
    otherSize !== extras.pizzaSizeLabel &&
    !/^\d+(\.\d+)?\s*lb$/i.test(otherSize)
  ) {
    pushSize(otherSize);
  }

  return { sizeBits };
}

/** "₹200 (was ₹250)" when discounted — native options can't render a strike-through. */
function priceLabel(actual: number, factor: number | null): string {
  const now = applyFactor(actual, factor);
  return now < actual ? `${formatINR(now)} (was ${formatINR(actual)})` : formatINR(actual);
}
