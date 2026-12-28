import { useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx";
import type { OrderStepId } from "./orderFlow";

export type OrderStepperStep = {
  id: OrderStepId;
  label: string;
};

export type OrderStepperPrimaryPlacement = "inline" | "sticky";

export type OrderStepperProps = {
  steps: readonly OrderStepperStep[];
  currentId: OrderStepId;
  onJump: (id: OrderStepId) => void;
  onBack: () => void;
  isFirst: boolean;
  children: ReactNode;
  /** Completed-step recap above the current step. */
  recap?: ReactNode;
  /** Slim cart / totals column (admin desktop). */
  aside?: ReactNode;
  /** Left of the primary action in the footer. */
  total?: ReactNode;
  /** Next / Place / Pay. Rendered in-flow and in the sticky bar. */
  primary: ReactNode | ((placement: OrderStepperPrimaryPlacement) => ReactNode);
  /** Replaces the default Back control (icon button from each app). */
  back?: ReactNode;
  title?: string;
  className?: string;
  headerClassName?: string;
  stepCaptionClassName?: string;
  titleClassName?: string;
  dotsClassName?: string;
  dotClassName?: string;
  activeDotClassName?: string;
  doneDotClassName?: string;
  layoutClassName?: string;
  bodyClassName?: string;
  asideClassName?: string;
  footerClassName?: string;
  footerHiddenClassName?: string;
  inlinePrimaryClassName?: string;
  backClassName?: string;
};

export function OrderStepper({
  steps,
  currentId,
  onJump,
  onBack,
  isFirst,
  children,
  recap,
  aside,
  total,
  primary,
  back,
  title,
  className,
  headerClassName,
  stepCaptionClassName,
  titleClassName,
  dotsClassName,
  dotClassName,
  activeDotClassName,
  doneDotClassName,
  layoutClassName,
  bodyClassName,
  asideClassName,
  footerClassName,
  footerHiddenClassName,
  inlinePrimaryClassName,
  backClassName,
}: OrderStepperProps) {
  const currentIndex = steps.findIndex((s) => s.id === currentId);
  const currentLabel = title ?? steps[currentIndex]?.label ?? "";
  const stepNumber = currentIndex + 1;
  const stepCount = steps.length;
  const renderPrimary = (placement: OrderStepperPrimaryPlacement) =>
    typeof primary === "function" ? primary(placement) : primary;

  const inlineRef = useRef<HTMLDivElement>(null);
  const [inlineVisible, setInlineVisible] = useState(true);

  useEffect(() => {
    const el = inlineRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setInlineVisible(Boolean(entry?.isIntersecting)),
      { threshold: 0.6, rootMargin: "0px 0px -80px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [currentId]);

  return (
    <div className={className}>
      <header className={headerClassName}>
        <p className={stepCaptionClassName}>
          Step {stepNumber} of {stepCount}
        </p>
        <ol className={cx("mt-1.5 flex items-center gap-1.5", dotsClassName)}>
          {steps.map((step, i) => {
            const isCurrent = step.id === currentId;
            const isDone = i < currentIndex;
            return (
              <li key={step.id}>
                <button
                  type="button"
                  disabled={!isDone}
                  onClick={() => onJump(step.id)}
                  aria-label={`${step.label}, step ${i + 1} of ${stepCount}`}
                  aria-current={isCurrent ? "step" : undefined}
                  className={cx(
                    "h-2.5 w-2.5 rounded-full transition",
                    dotClassName,
                    isCurrent && activeDotClassName,
                    isDone && doneDotClassName,
                    isDone && "cursor-pointer",
                    !isDone && !isCurrent && "cursor-default opacity-70",
                  )}
                />
              </li>
            );
          })}
        </ol>
        {currentLabel && <h2 className={cx("mt-2", titleClassName)}>{currentLabel}</h2>}
      </header>

      <div className={layoutClassName}>
        <div className={bodyClassName}>
          {recap}
          {children}
          <div ref={inlineRef} className={inlinePrimaryClassName}>
            {renderPrimary("inline")}
          </div>
        </div>
        {aside != null && <aside className={asideClassName}>{aside}</aside>}
      </div>

      <div className={cx(footerClassName, inlineVisible && footerHiddenClassName)}>
        <div className="flex h-11 w-11 shrink-0 items-center justify-center">
          {!isFirst &&
            (back ?? (
              <button type="button" onClick={onBack} className={backClassName} aria-label="Back">
                Back
              </button>
            ))}
        </div>
        <div className="min-w-0 flex-1 text-center">{total}</div>
        <div className="flex shrink-0 items-center justify-end">{renderPrimary("sticky")}</div>
      </div>
    </div>
  );
}
