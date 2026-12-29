import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

const MSG91_WA_BASE = "https://control.msg91.com/api/v5/whatsapp";
/** Session text — https://docs.msg91.com/whatsapp/send-message-in-text */
const MSG91_WA_TEXT_URL = `${MSG91_WA_BASE}/whatsapp-outbound-message/`;
/** Approved templates — https://docs.msg91.com/whatsapp/template-bulk */
const MSG91_WA_BULK_URL = `${MSG91_WA_BASE}/whatsapp-outbound-message/bulk/`;
const MSG91_WA_NUMBERS_URL = `${MSG91_WA_BASE}/whatsapp-activation/`;

function digits(phone: string): string {
  const raw = phone.replace(/\D/g, "");
  if (raw.length === 10) return `91${raw}`;
  return raw;
}

/** 9198****3210 — enough to match an order, not a dump of the number. */
export function maskWaPhone(phone: string): string {
  const d = digits(phone);
  if (d.length < 6) return "****";
  return `${d.slice(0, 2)}****${d.slice(-4)}`;
}

function msg91Message(value: unknown): string | undefined {
  if (typeof value === "string") return value.slice(0, 400);
  if (Array.isArray(value)) return value.map(String).join("; ").slice(0, 400);
  if (value == null) return undefined;
  try {
    return JSON.stringify(value).slice(0, 400);
  } catch {
    return String(value).slice(0, 400);
  }
}

function summarizeMsg91(rawText: string): {
  msg91Type?: string;
  msg91Status?: string;
  msg91Message?: string;
  requestId?: string;
  hasError?: boolean;
  detail: string;
} {
  let parsed: Record<string, unknown> = {};
  try {
    parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
  } catch {
    return { detail: rawText.slice(0, 500) };
  }
  const data = parsed.data && typeof parsed.data === "object" ? (parsed.data as Record<string, unknown>) : {};
  const requestId =
    (typeof parsed.request_id === "string" && parsed.request_id) ||
    (typeof data.request_id === "string" && data.request_id) ||
    undefined;
  return {
    msg91Type: typeof parsed.type === "string" ? parsed.type : undefined,
    msg91Status: typeof parsed.status === "string" ? parsed.status : undefined,
    msg91Message: msg91Message(parsed.message ?? parsed.error ?? parsed.errors),
    requestId,
    hasError: parsed.hasError === true || parsed.type === "error",
    detail: rawText.slice(0, 500),
  };
}

function waAuthKey(): string | undefined {
  return env.MSG91_WHATSAPP_AUTH_KEY || env.MSG91_AUTH_KEY;
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(waAuthKey() && env.MSG91_WHATSAPP_NUMBER);
}

/** Recipients from env (comma-separated). Empty until WhatsApp is wired. */
export function staffWhatsAppFromEnv(): string[] {
  const raw = env.WHATSAPP_STAFF_TO?.trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((p) => digits(p.trim()))
    .filter((p) => p.length >= 10);
}

/** Meta/MSG91 body params reject newlines and long runs of spaces. */
export function waText(value: string): string {
  const cleaned = value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim();
  return cleaned.slice(0, 1024) || "-";
}

export function staffWhatsAppRecipients(extraPhones: string[] = []): string[] {
  return [...new Set([...staffWhatsAppFromEnv(), ...extraPhones.map(digits)])].filter(Boolean);
}

function integratedNumber(): string {
  return env.MSG91_WHATSAPP_NUMBER!.replace(/\D/g, "");
}

function msg91Headers(): Record<string, string> {
  return {
    accept: "application/json",
    "Content-Type": "application/json",
    authkey: waAuthKey()!,
  };
}

type IntegratedWaNumber = { number: string; status?: string };

async function fetchIntegratedNumbers(): Promise<IntegratedWaNumber[]> {
  try {
    const res = await fetch(MSG91_WA_NUMBERS_URL, { headers: msg91Headers() });
    const raw = await res.text();
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const rows = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.data)
        ? parsed.data
        : [];
    const listed: IntegratedWaNumber[] = [];
    for (const row of rows) {
      const rec = row && typeof row === "object" ? (row as Record<string, unknown>) : {};
      const number = String(rec.integrated_number ?? rec.number ?? "").replace(/\D/g, "");
      if (!number) continue;
      listed.push({
        number,
        status: typeof rec.status === "string" ? rec.status : undefined,
      });
    }
    return listed;
  } catch (err) {
    logger.warn({ err }, "whatsapp could not list MSG91 integrated numbers");
    return [];
  }
}

export async function getWhatsAppApiStatus() {
  const envNumber = env.MSG91_WHATSAPP_NUMBER ? digits(env.MSG91_WHATSAPP_NUMBER) : null;
  const listed = waAuthKey() ? await fetchIntegratedNumbers() : [];
  return {
    configured: isWhatsAppConfigured(),
    hasAuthKey: Boolean(waAuthKey()),
    usingSeparateWhatsAppAuthKey: Boolean(env.MSG91_WHATSAPP_AUTH_KEY),
    envNumber,
    numbersThisKeySees: listed,
    keySeesEnvNumber: envNumber ? listed.some((row) => row.number === envNumber) : false,
  };
}

async function explainNotIntegrated(tried: string, apiMessage: string): Promise<string> {
  const listed = await fetchIntegratedNumbers();
  if (listed.length === 0) {
    return `${apiMessage}. Sending from the MSG91 website uses your login, not the server auth key. This key’s “list numbers” API returned none (integrated_number was empty). In MSG91 → Authkey, open the key stored in MSG91_AUTH_KEY / MSG91_WHATSAPP_AUTH_KEY and confirm its rule allows WhatsApp, IP security is off or this server is whitelisted, then retry.`;
  }
  const same = listed.find((row) => row.number === tried);
  if (same && same.status && same.status.toLowerCase() !== "active") {
    return `${apiMessage}. ${tried} is on the account but status is “${same.status}”. Finish onboarding in MSG91 → WhatsApp → Number.`;
  }
  const names = listed.map((row) => `${row.number}${row.status ? ` (${row.status})` : ""}`).join(", ");
  return `${apiMessage}. MSG91_WHATSAPP_NUMBER is ${tried}, but this auth key’s integrated numbers are: ${names}. Put one of those in MSG91_WHATSAPP_NUMBER.`;
}

function templateLanguage(template: string): string {
  if (
    template === env.WHATSAPP_TPL_ORDER_CONFIRM ||
    template === "keyafe_order_confirmation"
  ) {
    return env.WHATSAPP_TPL_CONFIRM_LANG;
  }
  return env.WHATSAPP_TEMPLATE_LANG;
}

type Msg91Component = { type: string; value: string; subtype?: string };

function templateComponents(args: {
  bodyParams: string[];
  buttonUrlSuffix?: string;
  headerImageUrl?: string;
}): Record<string, Msg91Component> {
  const components: Record<string, Msg91Component> = {};
  if (args.headerImageUrl) {
    components.header_1 = { type: "image", value: args.headerImageUrl };
  }
  args.bodyParams.forEach((text, i) => {
    components[`body_${i + 1}`] = { type: "text", value: waText(text) };
  });
  if (args.buttonUrlSuffix) {
    components.button_1 = {
      subtype: "url",
      type: "text",
      value: waText(args.buttonUrlSuffix),
    };
  }
  return components;
}

/**
 * Sends an approved MSG91 WhatsApp template. No-ops (with a log) until the
 * auth key and integrated WhatsApp number are set. Failures are logged and
 * never thrown to order-notify callers.
 *
 * Never pass `order.deliveryPhone` when `order.isSurpriseGift` is true —
 * notify the buyer (`customerPhone`) only.
 */
export type WhatsAppSendResult = {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  requestId?: string;
  detail?: string;
  to: string[];
};

export async function sendWhatsAppTemplate(args: {
  to: string | string[];
  template: string;
  bodyParams: string[];
  buttonUrlSuffix?: string;
  headerImageUrl?: string;
  event?: string;
  orderId?: string;
  orderNumber?: string;
}): Promise<WhatsAppSendResult> {
  const to = [...new Set((Array.isArray(args.to) ? args.to : [args.to]).map(digits))].filter(
    (p) => p.length >= 10,
  );
  const language = templateLanguage(args.template);
  const base = {
    event: args.event,
    orderId: args.orderId,
    orderNumber: args.orderNumber,
    template: args.template,
    language,
    to: to.map(maskWaPhone),
    toCount: to.length,
    bodyParamCount: args.bodyParams.length,
    bodyParamLengths: args.bodyParams.map((p) => waText(p).length),
    hasButton: Boolean(args.buttonUrlSuffix),
    hasHeaderImage: Boolean(args.headerImageUrl),
    configured: isWhatsAppConfigured(),
    hasAuthKey: Boolean(waAuthKey()),
    usingWhatsAppAuthKey: Boolean(env.MSG91_WHATSAPP_AUTH_KEY),
    hasIntegratedNumber: Boolean(env.MSG91_WHATSAPP_NUMBER),
    namespaceSet: Boolean(env.MSG91_WHATSAPP_NAMESPACE),
    integratedNumber: env.MSG91_WHATSAPP_NUMBER ? maskWaPhone(env.MSG91_WHATSAPP_NUMBER) : undefined,
  };

  logger.info(base, "whatsapp send start");

  if (!isWhatsAppConfigured()) {
    logger.warn(
      { ...base, reason: "not_configured" },
      "whatsapp skipped (MSG91_AUTH_KEY / MSG91_WHATSAPP_NUMBER not set)",
    );
    return {
      ok: false,
      skipped: true,
      reason: "WhatsApp is not configured (MSG91_AUTH_KEY / MSG91_WHATSAPP_NUMBER).",
      to: base.to,
    };
  }

  if (to.length === 0) {
    logger.warn({ ...base, reason: "no_recipient" }, "whatsapp skipped — no recipient");
    return { ok: false, skipped: true, reason: "No recipient number.", to: [] };
  }

  const body = {
    integrated_number: integratedNumber(),
    content_type: "template",
    payload: {
      messaging_product: "whatsapp",
      type: "template",
      template: {
        name: args.template,
        language: { code: language, policy: "deterministic" },
        ...(env.MSG91_WHATSAPP_NAMESPACE
          ? { namespace: env.MSG91_WHATSAPP_NAMESPACE }
          : {}),
        to_and_components: [
          {
            to,
            components: templateComponents(args),
          },
        ],
      },
    },
  };

  try {
    const res = await fetch(MSG91_WA_BULK_URL, {
      method: "POST",
      headers: msg91Headers(),
      body: JSON.stringify(body),
    });
    const rawText = await res.text().catch(() => "");
    const msg91 = summarizeMsg91(rawText);
    const failed = !res.ok || msg91.hasError || msg91.msg91Type === "error";

    if (failed) {
      logger.error(
        { ...base, httpStatus: res.status, ...msg91 },
        "whatsapp send failed",
      );
      const apiMessage = msg91.msg91Message || `MSG91 HTTP ${res.status}`;
      const reason = /not integrated/i.test(apiMessage)
        ? await explainNotIntegrated(integratedNumber(), apiMessage)
        : apiMessage;
      return {
        ok: false,
        reason,
        requestId: msg91.requestId,
        detail: msg91.detail,
        to: base.to,
      };
    }

    logger.info(
      { ...base, httpStatus: res.status, ...msg91 },
      "whatsapp sent",
    );
    return { ok: true, requestId: msg91.requestId, to: base.to };
  } catch (err) {
    logger.error({ err, ...base }, "whatsapp send failed");
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "WhatsApp request failed",
      to: base.to,
    };
  }
}

/**
 * Free-form text (MSG91 “send message in text”). Only delivers inside the
 * 24-hour window after the customer last wrote to the business number.
 * Order alerts still use sendWhatsAppTemplate.
 */
export async function sendWhatsAppText(args: {
  to: string;
  text: string;
  event?: string;
  orderId?: string;
  orderNumber?: string;
}): Promise<WhatsAppSendResult> {
  const to = digits(args.to);
  const sender = env.MSG91_WHATSAPP_NUMBER ? integratedNumber() : "";
  const base = {
    event: args.event,
    orderId: args.orderId,
    orderNumber: args.orderNumber,
    contentType: "text",
    to: to.length >= 10 ? [maskWaPhone(to)] : [],
    toCount: to.length >= 10 ? 1 : 0,
    configured: isWhatsAppConfigured(),
    hasAuthKey: Boolean(waAuthKey()),
    usingWhatsAppAuthKey: Boolean(env.MSG91_WHATSAPP_AUTH_KEY),
    integratedNumber: sender ? maskWaPhone(sender) : undefined,
  };

  logger.info(base, "whatsapp text send start");

  if (!isWhatsAppConfigured()) {
    logger.warn({ ...base, reason: "not_configured" }, "whatsapp skipped (not configured)");
    return {
      ok: false,
      skipped: true,
      reason: "WhatsApp is not configured (MSG91 auth key / MSG91_WHATSAPP_NUMBER).",
      to: base.to,
    };
  }
  if (to.length < 10) {
    return { ok: false, skipped: true, reason: "No recipient number.", to: [] };
  }

  const url = new URL(MSG91_WA_TEXT_URL);
  url.searchParams.set("integrated_number", sender);
  url.searchParams.set("recipient_number", to);
  url.searchParams.set("content_type", "text");
  url.searchParams.set("text", args.text);

  try {
    const res = await fetch(url, { method: "POST", headers: msg91Headers() });
    const rawText = await res.text().catch(() => "");
    const msg91 = summarizeMsg91(rawText);
    const failed = !res.ok || msg91.hasError || msg91.msg91Type === "error";
    if (failed) {
      logger.error({ ...base, httpStatus: res.status, ...msg91 }, "whatsapp text send failed");
      const apiMessage = msg91.msg91Message || `MSG91 HTTP ${res.status}`;
      const reason = /not integrated/i.test(apiMessage)
        ? await explainNotIntegrated(sender, apiMessage)
        : apiMessage;
      return {
        ok: false,
        reason,
        requestId: msg91.requestId,
        detail: msg91.detail,
        to: base.to,
      };
    }
    logger.info({ ...base, httpStatus: res.status, ...msg91 }, "whatsapp text sent");
    return { ok: true, requestId: msg91.requestId, to: base.to };
  } catch (err) {
    logger.error({ err, ...base }, "whatsapp text send failed");
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "WhatsApp request failed",
      to: base.to,
    };
  }
}

/**
 * Sample order-confirmation template. Templates can start a chat; session
 * text cannot, so a “success” on sendWhatsAppText often never arrives.
 */
export async function sendWhatsAppTest(to: string): Promise<WhatsAppSendResult> {
  const dest = digits(to);
  const sender = env.MSG91_WHATSAPP_NUMBER ? integratedNumber() : "";
  if (sender && dest === sender) {
    return {
      ok: false,
      reason: "Don’t send to the business WhatsApp number itself. Use your personal phone.",
      to: [maskWaPhone(dest)],
    };
  }
  return sendWhatsAppTemplate({
    event: "manual_test",
    orderNumber: "KEY-TEST-000",
    to: dest,
    template: env.WHATSAPP_TPL_ORDER_CONFIRM,
    bodyParams: ["Test", "KEY-TEST-000"],
    buttonUrlSuffix: "test/success",
  });
}
