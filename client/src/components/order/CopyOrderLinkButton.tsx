import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/cn";

export function customerOrderUrl(orderId: string): string {
  return `${window.location.origin}/order/${orderId}/success`;
}

export function CopyOrderLinkButton({
  orderId,
  className,
}: {
  orderId: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(customerOrderUrl(orderId));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* leave uncopied — user can still open View details */
    }
  };

  return (
    <button
      type="button"
      onClick={() => void copy()}
      className={cn(
        "inline-flex items-center gap-1.5 text-sm font-medium text-brand-500 hover:text-brand-700",
        className,
      )}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : "Copy link"}
    </button>
  );
}
