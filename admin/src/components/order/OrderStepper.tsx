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
          ? "bg-brand-500 text-white hover:bg-brand-700 disabled:opacity-50"
          : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50",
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
  asideClassName,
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
      className={cn("pb-24", className)}
      headerClassName={cn("mb-4", headerClassName)}
      stepCaptionClassName={cn(
        "text-xs font-medium tracking-wide text-slate-500",
        props.stepCaptionClassName,
      )}
      titleClassName={cn("text-lg font-semibold text-slate-900", titleClassName)}
      footerHiddenClassName={cn(
        "pointer-events-none translate-y-full",
        props.footerHiddenClassName,
      )}
      inlinePrimaryClassName={cn("mt-6 flex justify-end lg:hidden", props.inlinePrimaryClassName)}
      dotsClassName={dotsClassName}
      dotClassName={cn("bg-slate-200", dotClassName)}
      activeDotClassName={cn("bg-brand-500", activeDotClassName)}
      doneDotClassName={cn("bg-brand-400", doneDotClassName)}
      layoutClassName={cn(
        "lg:grid lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start lg:gap-6",
        layoutClassName,
      )}
      bodyClassName={cn("min-w-0", bodyClassName)}
      asideClassName={cn("mt-4 lg:sticky lg:top-24 lg:mt-0", asideClassName)}
      footerClassName={cn(
        "fixed inset-x-0 bottom-0 z-10 flex items-center gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur transition-transform duration-200",
        footerClassName,
      )}
      backClassName={backClassName}
    />
  );
}
