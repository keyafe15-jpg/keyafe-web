import { useCallback, useMemo, useState } from "react";
import {
  ORDER_STEP_LABELS,
  orderStepLabel,
  visibleOrderSteps,
  type OrderFinishMode,
  type OrderFulfillment,
  type OrderStepId,
} from "./orderFlow";

export function useOrderSteps({
  mode,
  fulfillment,
  isStepValid,
  labels: labelOverrides,
}: {
  mode: OrderFinishMode;
  fulfillment: OrderFulfillment;
  isStepValid: (id: OrderStepId) => boolean;
  labels?: Partial<Record<OrderStepId, string>>;
}) {
  const steps = useMemo(() => visibleOrderSteps({ mode, fulfillment }), [mode, fulfillment]);
  const [index, setIndex] = useState(0);
  const safeIndex = Math.min(Math.max(0, index), Math.max(0, steps.length - 1));
  const current = steps[safeIndex] ?? "order";
  const isFirst = safeIndex <= 0;
  const isLast = safeIndex >= steps.length - 1;
  const canAdvance = isStepValid(current);

  const labels = useMemo(() => {
    const next = { ...ORDER_STEP_LABELS, ...labelOverrides };
    if (mode === "link") next.pay = labelOverrides?.pay ?? "Link";
    return next;
  }, [labelOverrides, mode]);

  const goNext = useCallback(() => {
    if (!canAdvance || isLast) return;
    setIndex((i) => i + 1);
  }, [canAdvance, isLast]);

  const goBack = useCallback(() => {
    if (isFirst) return;
    setIndex((i) => Math.max(0, i - 1));
  }, [isFirst]);

  const jumpTo = useCallback(
    (id: OrderStepId) => {
      const i = steps.indexOf(id);
      if (i < 0 || i > safeIndex) return;
      setIndex(i);
    },
    [steps, safeIndex],
  );

  return {
    steps,
    current,
    index: safeIndex,
    isFirst,
    isLast,
    canAdvance,
    labels,
    title: orderStepLabel(current, labels),
    goNext,
    goBack,
    jumpTo,
  };
}
