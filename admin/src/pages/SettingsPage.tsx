import { useEffect, useState } from "react";
import { useBooksPrivacy, useUpdateBooksPrivacy } from "@/hooks/useAdminBooks";
import { useBusinessUpi, useUpdateBusinessUpi } from "@/hooks/useBusinessUpi";
import {
  useBusinessContact,
  useSendWhatsAppTest,
  useUpdateBusinessContact,
  useWhatsAppApiStatus,
} from "@/hooks/useBusinessContact";
import {
  useBusinessGst,
  useUpdateBusinessGst,
  type BusinessGst,
  type RegisteredAddress,
} from "@/hooks/useBusinessGst";
import {
  Field,
  inputClass,
  selectClass,
  submitClass,
  textareaClass,
} from "@/components/form/Field";
import { gstinIssue, gstinStateCode, normalizeGstin } from "@/lib/gstin";
import { SELECTABLE_STATES, stateNameFromCode } from "@/lib/indiaStates";
import { cn } from "@/lib/cn";
import { InfoRow, SettingsCard } from "./settings/SettingsSection";
import { StorefrontProfileSection } from "./settings/StorefrontProfileSection";

export function SettingsPage() {
  return (
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">Settings</h1>
      <p className="mt-1 text-sm text-slate-500">Business, website, GST, invoicing.</p>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
        <ContactSettingsSection />
        <StorefrontProfileSection />
        <UpiSettingsSection />
        <BusinessGstSection />
        <BooksPrivacySection />
      </div>
    </div>
  );
}

function BooksPrivacySection() {
  const { data, isLoading } = useBooksPrivacy();
  const update = useUpdateBooksPrivacy();
  const on = Boolean(data?.maskSalaries);
  return (
    <SettingsCard
      title="Books privacy"
      description="Turn on before a staff demo. Salary amounts and who was paid drop out of the books and the dashboard."
    >
      {isLoading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <button
          type="button"
          disabled={update.isPending}
          onClick={() => update.mutate({ maskSalaries: !on })}
          className={cn(
            "rounded-full border px-3 py-1 text-xs font-medium transition disabled:opacity-50",
            on
              ? "border-brand-500 bg-brand-500 text-white"
              : "border-slate-200 bg-white text-slate-700 hover:border-brand-300",
          )}
        >
          {on ? "Salaries hidden" : "Salaries visible"}
        </button>
      )}
      {update.isError && (
        <p className="mt-2 text-xs text-red-700">
          {update.error instanceof Error ? update.error.message : "Could not save"}
        </p>
      )}
    </SettingsCard>
  );
}

function ContactSettingsSection() {
  const { data, isLoading } = useBusinessContact();
  const update = useUpdateBusinessContact();

  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState("");
  const [altPhone, setAltPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notifyEmail, setNotifyEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  const resetFromServer = () => {
    setPhone(data?.supportPhone ?? "");
    setAltPhone(data?.altPhone ?? "");
    setEmail(data?.supportEmail ?? "");
    setNotifyEmail(data?.orderNotificationEmail ?? "");
    setError(null);
  };

  const submit = async () => {
    setError(null);
    try {
      await update.mutateAsync({
        supportPhone: phone.trim(),
        altPhone: altPhone.trim() || null,
        supportEmail: email.trim(),
        orderNotificationEmail: notifyEmail.trim() || null,
      });
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    }
  };

  return (
    <SettingsCard
      title="Contact & notifications"
      description="Shown on the website and printed on invoices, challans and customer emails. Order alerts are emailed to the notification address."
      editing={editing}
      onEdit={() => {
        resetFromServer();
        setEditing(true);
      }}
      onCancel={() => {
        resetFromServer();
        setEditing(false);
      }}
    >

      {isLoading ? (
        <p className="mt-4 text-sm text-slate-500">Loading…</p>
      ) : editing ? (
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!update.isPending) void submit();
          }}
        >
          <Field
            label="Support phone"
            hint="Shown on the website, invoices and emails, and used for the WhatsApp button. Also gets WhatsApp order alerts."
          >
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="9330048665"
              required
              className={inputClass}
            />
          </Field>
          <Field label="Other phone" hint="Optional second number shown on the website.">
            <input
              type="tel"
              value={altPhone}
              onChange={(e) => setAltPhone(e.target.value)}
              placeholder="9883186892"
              className={inputClass}
            />
          </Field>
          <Field
            label="Support email"
            hint="Shown on the website and invoices; customer emails' reply-to address."
          >
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="support@keyafe.com"
              required
              className={inputClass}
            />
          </Field>
          <Field
            label="Order alerts email"
            hint="New-order and cancellation emails. Leave blank to use the support email."
          >
            <input
              type="email"
              value={notifyEmail}
              onChange={(e) => setNotifyEmail(e.target.value)}
              placeholder={email || "orders@keyafe.com"}
              className={inputClass}
            />
          </Field>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <button type="submit" disabled={update.isPending} className={submitClass}>
            {update.isPending ? "Saving…" : "Save"}
          </button>
        </form>
      ) : (
        <dl className="mt-4 space-y-3 rounded-lg border border-slate-100 bg-slate-50/70 p-4">
          <InfoRow label="Support phone" value={data?.supportPhone} />
          <InfoRow label="Other phone" value={data?.altPhone} />
          <InfoRow label="Support email" value={data?.supportEmail} />
          <InfoRow
            label="Order alerts email"
            value={
              data?.orderNotificationEmail ||
              (data?.supportEmail && <span className="text-slate-500">Same as support email</span>)
            }
          />
        </dl>
      )}
      {!editing && <WhatsAppTestButton defaultPhone={data?.supportPhone} />}
    </SettingsCard>
  );
}

function WhatsAppTestButton({ defaultPhone }: { defaultPhone?: string }) {
  const send = useSendWhatsAppTest();
  const status = useWhatsAppApiStatus();
  const [phone, setPhone] = useState(defaultPhone ?? "");
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (defaultPhone && !phone) setPhone(defaultPhone);
  }, [defaultPhone, phone]);

  const submit = async () => {
    setNote(null);
    try {
      const result = await send.mutateAsync(phone.trim() || undefined);
      const where = result.to[0] ?? "that number";
      setNote(
        `MSG91 accepted a confirmation template to ${where}${result.requestId ? ` · ${result.requestId}` : ""}. If nothing arrives, check MSG91 → WhatsApp → Logs.`,
      );
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not send test");
    }
  };

  return (
    <div className="mt-4 rounded-lg border border-slate-100 bg-slate-50/70 p-4">
      <p className="text-xs font-medium text-slate-700">Send a test WhatsApp</p>
      <p className="mt-0.5 text-[11px] text-slate-500">
        Sends the order-confirmation template (can start a chat). Use your personal phone, not 917003416278.
      </p>
      {status.data && (
        <p className="mt-2 text-[11px] text-slate-600">
          Server env number: {status.data.envNumber ?? "not set"}. This API key sees:{" "}
          {status.data.numbersThisKeySees.length > 0
            ? status.data.numbersThisKeySees.map((n) => n.number).join(", ")
            : "none"}
          {status.data.envNumber && !status.data.keySeesEnvNumber
            ? ". Dashboard Active is not enough — this key does not list that number."
            : null}
        </p>
      )}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field label="Phone" className="min-w-0 flex-1">
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="9330048665"
            className={inputClass}
          />
        </Field>
        <button
          type="button"
          disabled={send.isPending}
          onClick={() => void submit()}
          className={cn(submitClass, "sm:mb-0.5")}
        >
          {send.isPending ? "Sending…" : "Send test WhatsApp"}
        </button>
      </div>
      {note && (
        <p className={cn("mt-2 text-xs", send.isError ? "text-red-700" : "text-emerald-700")}>
          {note}
        </p>
      )}
    </div>
  );
}

function UpiSettingsSection() {
  const { data, isLoading } = useBusinessUpi();
  const update = useUpdateBusinessUpi();

  const [editing, setEditing] = useState(false);
  const [upiId, setUpiId] = useState("");
  const [upiPayeeName, setUpiPayeeName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data) {
      setUpiId(data.upiId ?? "");
      setUpiPayeeName(data.upiPayeeName ?? "");
      // First visit with nothing configured → open the form.
      if (!data.upiId && !data.upiPayeeName) setEditing(true);
    }
  }, [data]);

  const resetFromServer = () => {
    setUpiId(data?.upiId ?? "");
    setUpiPayeeName(data?.upiPayeeName ?? "");
    setError(null);
  };

  const submit = async () => {
    setError(null);
    try {
      await update.mutateAsync({
        upiId: upiId.trim() || null,
        upiPayeeName: upiPayeeName.trim() || null,
      });
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    }
  };

  return (
    <SettingsCard
      title="UPI payment collection"
      description="Shown to customers on order links so they can pay you directly — no gateway, no fees."
      editing={editing}
      onEdit={() => {
        resetFromServer();
        setEditing(true);
      }}
      onCancel={() => {
        resetFromServer();
        setEditing(false);
      }}
    >

      {isLoading ? (
        <p className="mt-4 text-sm text-slate-500">Loading…</p>
      ) : editing ? (
        <div className="mt-4 space-y-4">
          <Field label="UPI ID (VPA)" hint="e.g. yourshop@okhdfcbank">
            <input
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="yourshop@upi"
              className={inputClass}
            />
          </Field>
          <Field
            label="Payee name"
            hint="Shown to the customer's UPI app. Defaults to your trade name."
          >
            <input
              value={upiPayeeName}
              onChange={(e) => setUpiPayeeName(e.target.value)}
              placeholder="Keyafe Foods"
              className={inputClass}
            />
          </Field>
          {error && <p className="text-xs text-red-700">{error}</p>}
          <button
            type="button"
            onClick={() => void submit()}
            disabled={update.isPending}
            className={submitClass}
          >
            {update.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      ) : (
        <dl className="mt-4 space-y-3 rounded-lg border border-slate-100 bg-slate-50/70 p-4">
          <InfoRow label="UPI ID" value={data?.upiId} />
          <InfoRow label="Payee name" value={data?.upiPayeeName} />
        </dl>
      )}
    </SettingsCard>
  );
}

function BusinessGstSection() {
  const { data, isLoading } = useBusinessGst();
  const update = useUpdateBusinessGst();

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<BusinessGst | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (data) {
      setForm(data);
      // Open form only when the business profile has never been filled in.
      if (!data.legalName.trim() || !data.tradeName.trim()) setEditing(true);
    }
  }, [data]);

  const resetFromServer = () => {
    if (data) setForm(data);
    setError(null);
  };

  const setField = <K extends keyof BusinessGst>(key: K, value: BusinessGst[K]) => {
    setError(null);
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const setAddress = (key: keyof RegisteredAddress, value: string) => {
    setError(null);
    setForm((prev) =>
      prev ? { ...prev, registeredAddress: { ...prev.registeredAddress, [key]: value } } : prev,
    );
  };

  const gstinError = form?.gstin && form.gstin.trim() ? gstinIssue(form.gstin) : null;

  const gstinState = form?.gstin ? gstinStateCode(form.gstin) : null;
  const stateMismatch =
    gstinState && gstinState !== form?.registeredAddress.stateCode
      ? `GSTIN is registered in ${stateNameFromCode(gstinState)} (${gstinState}) but the address below says ${
          stateNameFromCode(form?.registeredAddress.stateCode) ?? "—"
        }. Fix whichever is wrong.`
      : null;

  const canSave =
    !!form &&
    form.legalName.trim().length >= 2 &&
    form.tradeName.trim().length >= 2 &&
    form.registeredAddress.line1.trim().length > 0 &&
    /^\d{6}$/.test(form.registeredAddress.pincode) &&
    !gstinError &&
    !stateMismatch &&
    !update.isPending;

  const submit = async () => {
    if (!form) return;
    setError(null);
    try {
      await update.mutateAsync({
        ...form,
        gstin: form.gstin?.trim() ? form.gstin.trim() : null,
      });
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    }
  };

  const addr = data?.registeredAddress;
  const addressLines = addr
    ? [addr.line1, addr.line2, [addr.city, addr.pincode].filter(Boolean).join(" — "), addr.state]
        .filter(Boolean)
        .join(", ")
    : null;

  return (
    <SettingsCard
      title="Business & GST"
      description='Printed on every tax invoice. Until a GSTIN is saved here, invoices are issued as a plain "Invoice" rather than a "Tax Invoice".'
      editing={editing}
      onEdit={() => {
        resetFromServer();
        setEditing(true);
      }}
      onCancel={() => {
        resetFromServer();
        setEditing(false);
      }}
    >

      {isLoading || !form || !data ? (
        <p className="mt-4 text-sm text-slate-500">Loading…</p>
      ) : editing ? (
        <div className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Legal name" hint="As registered with GST">
              <input
                value={form.legalName}
                onChange={(e) => setField("legalName", e.target.value)}
                placeholder="Keyafe Foods"
                className={inputClass}
              />
            </Field>
            <Field label="Trade name" hint="The name customers know">
              <input
                value={form.tradeName}
                onChange={(e) => setField("tradeName", e.target.value)}
                placeholder="Keyafe"
                className={inputClass}
              />
            </Field>
          </div>

          <Field
            label="GSTIN"
            hint={
              gstinError ??
              "15 characters from your GST certificate. Leave blank if not registered."
            }
          >
            <input
              value={form.gstin ?? ""}
              onChange={(e) => setField("gstin", normalizeGstin(e.target.value).slice(0, 15))}
              placeholder="19AAACR5055K1Z7"
              spellCheck={false}
              className={cn(inputClass, "font-mono tracking-wide")}
            />
          </Field>

          <Field label="GST scheme" hint="Composition dealers cannot charge GST on invoices">
            <select
              value={form.gstScheme}
              onChange={(e) => setField("gstScheme", e.target.value as BusinessGst["gstScheme"])}
              className={selectClass}
            >
              <option value="REGULAR">Regular</option>
              <option value="COMPOSITE">Composition</option>
            </select>
          </Field>

          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <p className="text-xs font-semibold text-slate-700">Registered address</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Field label="Address line 1" className="sm:col-span-2">
                <input
                  value={form.registeredAddress.line1}
                  onChange={(e) => setAddress("line1", e.target.value)}
                  placeholder="12A, Grand Trunk Road"
                  className={inputClass}
                />
              </Field>
              <Field label="Address line 2" className="sm:col-span-2">
                <input
                  value={form.registeredAddress.line2 ?? ""}
                  onChange={(e) => setAddress("line2", e.target.value)}
                  placeholder="Belur"
                  className={inputClass}
                />
              </Field>
              <Field label="City">
                <input
                  value={form.registeredAddress.city}
                  onChange={(e) => setAddress("city", e.target.value)}
                  placeholder="Howrah"
                  className={inputClass}
                />
              </Field>
              <Field label="Pincode">
                <input
                  inputMode="numeric"
                  maxLength={6}
                  value={form.registeredAddress.pincode}
                  onChange={(e) =>
                    setAddress("pincode", e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="711202"
                  className={inputClass}
                />
              </Field>
              <Field
                label="State"
                hint="Decides CGST+SGST vs IGST on every order"
                className="sm:col-span-2"
              >
                <select
                  value={form.registeredAddress.stateCode}
                  onChange={(e) => {
                    const stateCode = e.target.value;
                    setForm((prev) =>
                      prev
                        ? {
                            ...prev,
                            registeredAddress: {
                              ...prev.registeredAddress,
                              stateCode,
                              state: stateNameFromCode(stateCode) ?? "",
                            },
                          }
                        : prev,
                    );
                    setError(null);
                  }}
                  className={selectClass}
                >
                  {SELECTABLE_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Invoice prefix" hint='Invoice numbers look like "KEY/26-27/0001"'>
              <input
                value={form.invoicePrefix}
                onChange={(e) =>
                  setField(
                    "invoicePrefix",
                    e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase(),
                  )
                }
                placeholder="KEY"
                className={inputClass}
              />
            </Field>
            <Field label="Financial year starts" hint="April for the Indian FY">
              <select
                value={form.fyStartMonth}
                onChange={(e) => setField("fyStartMonth", Number(e.target.value))}
                className={selectClass}
              >
                {MONTHS.map((month, idx) => (
                  <option key={month} value={idx + 1}>
                    {month}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field
            label="Delivery challan terms"
            hint="Printed in the terms box on every challan. Leave blank to omit the box."
          >
            <textarea
              value={form.challanTerms ?? ""}
              onChange={(e) => setField("challanTerms", e.target.value)}
              rows={3}
              maxLength={600}
              placeholder="Goods once delivered will not be taken back. Please check the goods and quantity before signing."
              className={textareaClass}
            />
          </Field>

          {stateMismatch && <p className="text-xs text-red-700">{stateMismatch}</p>}
          {error && <p className="text-xs text-red-700">{error}</p>}

          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSave}
            className={submitClass}
          >
            {update.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      ) : (
        <dl className="mt-4 space-y-3 rounded-lg border border-slate-100 bg-slate-50/70 p-4">
          <InfoRow label="Legal name" value={data.legalName} />
          <InfoRow label="Trade name" value={data.tradeName} />
          <InfoRow
            label="GSTIN"
            value={
              data.gstin ? (
                <span className="font-mono tracking-wide">{data.gstin}</span>
              ) : (
                "Not registered"
              )
            }
          />
          <InfoRow
            label="GST scheme"
            value={data.gstScheme === "COMPOSITE" ? "Composition" : "Regular"}
          />
          <InfoRow label="Address" value={addressLines} />
          <InfoRow label="Invoice prefix" value={data.invoicePrefix} />
          <InfoRow
            label="FY starts"
            value={MONTHS[data.fyStartMonth - 1] ?? `Month ${data.fyStartMonth}`}
          />
          <InfoRow label="Challan terms" value={data.challanTerms} />
        </dl>
      )}
    </SettingsCard>
  );
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
