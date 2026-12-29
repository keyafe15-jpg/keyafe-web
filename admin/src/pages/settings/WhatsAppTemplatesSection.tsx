import { useEffect, useState } from "react";
import { Field, inputClass, submitClass } from "@/components/form/Field";
import {
  useBusinessContact,
  useSendWhatsAppTest,
  useWhatsAppApiStatus,
  useWhatsAppTemplates,
  type WhatsAppTemplateKey,
} from "@/hooks/useBusinessContact";
import { cn } from "@/lib/cn";
import { SettingsCard } from "./SettingsSection";

function resultNote(result: {
  to: string[];
  requestId: string | null;
  delivery: { status: string | null; failureReason: string | null } | null;
}): string {
  const bits = [
    result.to.length ? result.to.join(", ") : null,
    result.delivery?.status,
    result.delivery?.failureReason,
    result.requestId,
  ].filter(Boolean);
  return bits.join(" · ") || "ok";
}

export function WhatsAppTemplatesSection() {
  const { data: contact } = useBusinessContact();
  const templates = useWhatsAppTemplates();
  const status = useWhatsAppApiStatus();
  const send = useSendWhatsAppTest();
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState<WhatsAppTemplateKey | null>(null);
  const [notes, setNotes] = useState<
    Partial<Record<WhatsAppTemplateKey, { ok: boolean; text: string }>>
  >({});

  useEffect(() => {
    if (contact?.supportPhone && !phone) setPhone(contact.supportPhone);
  }, [contact?.supportPhone, phone]);

  const submit = async (template: WhatsAppTemplateKey) => {
    setSending(template);
    try {
      const result = await send.mutateAsync({
        phone: phone.trim() || undefined,
        template,
      });
      const failed = Boolean(result.delivery?.failureReason);
      setNotes((prev) => ({
        ...prev,
        [template]: { ok: !failed, text: resultNote(result) },
      }));
    } catch (err) {
      setNotes((prev) => ({
        ...prev,
        [template]: {
          ok: false,
          text: err instanceof Error ? err.message : "Could not send test",
        },
      }));
    } finally {
      setSending(null);
    }
  };

  const rows = templates.data?.templates ?? [];

  return (
    <SettingsCard
      title="WhatsApp templates"
      description="Same send as a real order. Customer templates go to the number below. Staff templates go to every staff number (env list + support phone)."
    >
      {status.data && (
        <p className="text-[11px] text-slate-600">
          Sender {status.data.envNumber ?? "not set"}
        </p>
      )}
      <p className="mt-2 text-[11px] text-slate-600">
        Staff:{" "}
        {templates.data?.staffTo.length
          ? templates.data.staffTo.join(", ")
          : "none — set WHATSAPP_STAFF_TO and/or support phone"}
      </p>
      <div className="mt-3 max-w-sm">
        <Field
          label="Customer phone"
          hint="Used only for customer templates. Staff sends ignore this and go to the list above."
        >
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="9330048665"
            className={inputClass}
          />
        </Field>
      </div>
      {templates.isLoading ? (
        <p className="mt-4 text-sm text-slate-500">Loading…</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-100">
          {rows.map((row) => {
            const note = notes[row.key];
            const busy = sending === row.key;
            const varsMismatch =
              row.msg91BodyVars != null &&
              row.msg91BodyVars > 0 &&
              row.msg91BodyVars !== row.bodyParamCount;
            return (
              <li key={row.key} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900">
                    {row.label}
                    <span className="ml-2 text-xs font-normal text-slate-500">
                      {row.audience}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {row.name} · {row.language}
                    {row.msg91Status ? ` · ${row.msg91Status}` : ""}
                    {varsMismatch
                      ? ` · MSG91 {{${row.msg91BodyVars}}} / we send ${row.bodyParamCount}`
                      : ""}
                  </p>
                  <p className="text-[11px] text-slate-400">{row.when}</p>
                  {note && (
                    <p
                      className={cn(
                        "mt-1 text-xs break-words",
                        note.ok ? "text-emerald-700" : "text-red-700",
                      )}
                    >
                      {note.text}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={Boolean(sending)}
                  onClick={() => void submit(row.key)}
                  className={cn(submitClass, "shrink-0 sm:mt-0.5")}
                >
                  {busy ? "Sending…" : "Send"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </SettingsCard>
  );
}
