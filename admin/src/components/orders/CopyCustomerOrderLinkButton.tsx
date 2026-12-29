import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { storefrontOrderUrl } from "@/lib/storefront";
import { cn } from "@/lib/cn";

export function CopyCustomerOrderLinkButton({
  orderId,
  className,
}: {
  orderId: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(storefrontOrderUrl(orderId));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* leave uncopied */
    }
  };

  return (
    <button
      type="button"
      onClick={() => void copy()}
      title="Copy the keyafe.com page the customer can open"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-brand-500 hover:text-brand-700",
        className,
      )}
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-600" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      {copied ? "Customer link copied" : "Copy customer link"}
    </button>
  );
}
