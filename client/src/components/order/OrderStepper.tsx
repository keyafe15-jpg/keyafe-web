import { ChevronLeft, ChevronRight } from "lucide-react";
import { OrderStepper as SharedOrderStepper, type OrderStepperProps } from "@keyafe/shared";
import { cn } from "@/lib/cn";

export function OrderStepIconButton({
  direction,
  onClick,
  disabled,
  className,
  label,
}: {
  direction: "back" | "next";
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  label?: string;
}) {
  const Icon = direction === "back" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={label ?? (direction === "back" ? "Back" : "Next")}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex h-11 shrink-0 items-center justify-center rounded-full text-sm font-medium transition",
        label ? "gap-1 px-4" : "w-11",
        direction === "next"
          ? "bg-brand-500 text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
          : "hover:border-cream-300 border border-cream-200 bg-white text-ink-700 hover:bg-cream-50",
        className,
      )}
    >
      {direction === "back" && <Icon className="h-5 w-5" strokeWidth={2.25} />}
      {label && <span>{label}</span>}
      {direction === "next" && <Icon className="h-5 w-5" strokeWidth={2.25} />}
    </button>
  );
}

export function OrderStepper({
  className,
  headerClassName,
  titleClassName,
  dotsClassName,
  dotClassName,
  activeDotClassName,
  doneDotClassName,
  layoutClassName,
  bodyClassName,
  footerClassName,
  backClassName,
  back,
  isFirst,
  onBack,
  ...props
}: OrderStepperProps) {
  return (
    <SharedOrderStepper
      {...props}
      isFirst={isFirst}
      onBack={onBack}
      back={
        back ?? <OrderStepIconButton direction="back" onClick={onBack} className={backClassName} />
      }
      className={cn("pb-28", className)}
      headerClassName={cn("mb-5 text-center", headerClassName)}
      stepCaptionClassName={cn(
        "text-xs font-semibold tracking-wider text-brand-700 uppercase",
        props.stepCaptionClassName,
      )}
      titleClassName={cn("font-display text-xl text-ink-900", titleClassName)}
      footerHiddenClassName={cn(
        "pointer-events-none translate-y-full",
        props.footerHiddenClassName,
      )}
      inlinePrimaryClassName={cn("mt-6 flex justify-end", props.inlinePrimaryClassName)}
      dotsClassName={cn("justify-center", dotsClassName)}
      dotClassName={cn("bg-cream-200", dotClassName)}
      activeDotClassName={cn("bg-brand-500", activeDotClassName)}
      doneDotClassName={cn("bg-brand-400", doneDotClassName)}
      layoutClassName={layoutClassName}
      bodyClassName={cn("min-w-0", bodyClassName)}
      footerClassName={cn(
        "fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-cream-200 bg-white/95 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur transition-transform duration-200 sm:gap-3 sm:px-4",
        footerClassName,
      )}
      backClassName={backClassName}
    />
  );
}
