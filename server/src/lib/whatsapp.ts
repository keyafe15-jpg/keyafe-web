import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

const MSG91_WA_BASE = "https://control.msg91.com/api/v5/whatsapp";
/** Session text — https://docs.msg91.com/whatsapp/send-message-in-text */
const MSG91_WA_TEXT_URL = `${MSG91_WA_BASE}/whatsapp-outbound-message/`;
/** Approved templates — https://docs.msg91.com/whatsapp/template-bulk */
const MSG91_WA_BULK_URL = `${MSG91_WA_BASE}/whatsapp-outbound-message/bulk/`;
const MSG91_WA_NUMBERS_URL = `${MSG91_WA_BASE}/whatsapp-activation/`;
const MSG91_WA_TEMPLATES_URL = `${MSG91_WA_BASE}/get-template-client`;
const MSG91_WA_LOGS_URL = "https://control.msg91.com/api/v5/report/logs/p/wa";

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
    msg91Message: msg91Message(
      parsed.message ?? parsed.error ?? parsed.errors ?? (typeof parsed.data === "string" ? parsed.data : undefined),
    ),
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

function istDateKey(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}

export type WhatsAppDelivery = {
  status: string | null;
  failureReason: string | null;
  messageType: string | null;
  templateName: string | null;
};

export async function lookupWhatsAppDelivery(requestId: string): Promise<WhatsAppDelivery | null> {
  if (!waAuthKey() || !requestId) return null;
  const day = istDateKey();
  const url = new URL(MSG91_WA_LOGS_URL);
  url.searchParams.set("startDate", day);
  url.searchParams.set("endDate", day);
  url.searchParams.set("requestId", requestId);
  url.searchParams.set(
    "fields",
    "requestId,status,failureReason,messageType,templateName,customerNumber",
  );
  try {
    const res = await fetch(url, { headers: msg91Headers() });
    const raw = await res.text();
    const parsed = raw ? (JSON.parse(raw) as { data?: unknown }) : {};
    const rows = Array.isArray(parsed.data) ? parsed.data : [];
    const row = rows[0] && typeof rows[0] === "object" ? (rows[0] as Record<string, unknown>) : null;
    if (!row) return null;
    return {
      status: typeof row.status === "string" ? row.status : null,
      failureReason: typeof row.failureReason === "string" ? row.failureReason : null,
      messageType: typeof row.messageType === "string" ? row.messageType : null,
      templateName: typeof row.templateName === "string" ? row.templateName : null,
    };
  } catch (err) {
    logger.warn({ err, requestId }, "whatsapp delivery lookup failed");
    return null;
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

function resultReason(msg91: ReturnType<typeof summarizeMsg91>, httpStatus: number): string {
  return msg91.msg91Message || msg91.detail || `MSG91 HTTP ${httpStatus}`;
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

export const WHATSAPP_TEMPLATE_KEYS = [
  "order_confirm",
  "new_order_staff",
  "order_updated",
  "order_cancelled",
  "order_cancelled_staff",
] as const;

export type WhatsAppTemplateKey = (typeof WHATSAPP_TEMPLATE_KEYS)[number];

type TemplateCatalogEntry = {
  key: WhatsAppTemplateKey;
  label: string;
  audience: "customer" | "staff";
  when: string;
  name: () => string;
};

const TEMPLATE_CATALOG: TemplateCatalogEntry[] = [
  {
    key: "order_confirm",
    label: "Order confirmed",
    audience: "customer",
    when: "New paid / COD order",
    name: () => env.WHATSAPP_TPL_ORDER_CONFIRM,
  },
  {
    key: "new_order_staff",
    label: "New order",
    audience: "staff",
    when: "Same moment as customer confirm — every staff number",
    name: () => env.WHATSAPP_TPL_NEW_ORDER_STAFF,
  },
  {
    key: "order_updated",
    label: "Order updated",
    audience: "customer",
    when: "Admin changes items / price / date",
    name: () => env.WHATSAPP_TPL_ORDER_UPDATED,
  },
  {
    key: "order_cancelled",
    label: "Order cancelled",
    audience: "customer",
    when: "Customer or admin cancels",
    name: () => env.WHATSAPP_TPL_CANCELLED,
  },
  {
    key: "order_cancelled_staff",
    label: "Order cancelled",
    audience: "staff",
    when: "Same moment as customer cancel — every staff number",
    name: () => env.WHATSAPP_TPL_CANCELLED_STAFF,
  },
];

type Msg91TemplateMeta = {
  name: string;
  language: string;
  status: string;
  bodyVariableCount: number;
  /** true = dynamic URL button, false = static URL button, null = none / unknown */
  urlButtonNeedsParam: boolean | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function countPlaceholders(text: string): number {
  const hits = [...text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  return hits.length === 0 ? 0 : Math.max(...hits);
}

function parseMsg91TemplateRow(row: unknown): Msg91TemplateMeta | null {
  const rec = asRecord(row);
  if (!rec) return null;
  const name = String(rec.name ?? rec.template_name ?? rec.element_name ?? "").trim();
  if (!name) return null;
  const language = String(
    rec.language ?? rec.template_language ?? rec.language_code ?? "",
  ).trim();
  const status = String(rec.status ?? rec.template_status ?? "").trim();

  let components: unknown = rec.components ?? rec.template_components ?? rec.component;
  if (typeof components === "string") {
    try {
      components = JSON.parse(components);
    } catch {
      components = [];
    }
  }

  let bodyVariableCount = 0;
  let urlButtonNeedsParam: boolean | null = null;
  const listed =
    Number(rec.variable_count ?? rec.no_of_variable ?? rec.body_variable_count) || 0;
  if (listed > 0) bodyVariableCount = listed;

  const markUrlButton = (url: string) => {
    const needs = url.includes("{{") || /\{\{\d+\}\}/.test(url);
    urlButtonNeedsParam = urlButtonNeedsParam === true || needs;
  };

  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const obj = asRecord(node);
    if (!obj) return;
    const type = String(obj.type ?? obj.component_type ?? "").toUpperCase();
    const text = String(obj.text ?? obj.body ?? obj.value ?? "");
    if (type === "BODY" || type === "HEADER") {
      bodyVariableCount = Math.max(bodyVariableCount, countPlaceholders(text));
    } else if (text && !type) {
      bodyVariableCount = Math.max(bodyVariableCount, countPlaceholders(text));
    }
    const url = String(obj.url ?? obj.website_url ?? obj.button_url ?? "");
    const btnType = String(obj.sub_type ?? obj.subtype ?? obj.type ?? "").toLowerCase();
    const isUrlButton = btnType === "url" || type === "URL";
    if (isUrlButton) {
      markUrlButton(url || text);
      if (urlButtonNeedsParam === null) urlButtonNeedsParam = false;
    } else if (url) {
      markUrlButton(url);
    }
    if (obj.buttons) walk(obj.buttons);
    if (obj.button) walk(obj.button);
  };
  walk(components);

  return { name, language, status, bodyVariableCount, urlButtonNeedsParam };
}

let templateMetaCache: { at: number; rows: Msg91TemplateMeta[] } | null = null;
const TEMPLATE_META_TTL_MS = 60_000;

async function fetchMsg91TemplateMeta(): Promise<Msg91TemplateMeta[]> {
  if (!waAuthKey() || !env.MSG91_WHATSAPP_NUMBER) return [];
  if (templateMetaCache && Date.now() - templateMetaCache.at < TEMPLATE_META_TTL_MS) {
    return templateMetaCache.rows;
  }
  try {
    const url = `${MSG91_WA_TEMPLATES_URL}/${integratedNumber()}`;
    const res = await fetch(url, { headers: msg91Headers() });
    const raw = await res.text();
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    const rec = asRecord(parsed);
    const rows = Array.isArray(parsed)
      ? parsed
      : Array.isArray(rec?.data)
        ? rec.data
        : Array.isArray(rec?.templates)
          ? rec.templates
          : [];
    const listed = rows
      .map(parseMsg91TemplateRow)
      .filter((row): row is Msg91TemplateMeta => Boolean(row));
    templateMetaCache = { at: Date.now(), rows: listed };
    return listed;
  } catch (err) {
    logger.warn({ err }, "whatsapp could not list MSG91 templates");
    return templateMetaCache?.rows ?? [];
  }
}

function pickTemplateMeta(
  rows: Msg91TemplateMeta[],
  name: string,
  preferredLanguage: string,
): Msg91TemplateMeta | undefined {
  const matches = rows.filter((row) => row.name === name);
  return (
    matches.find((row) => row.language === preferredLanguage) ??
    matches.find((row) => row.status.toLowerCase() === "approved") ??
    matches[0]
  );
}

async function resolveTemplateMeta(name: string): Promise<Msg91TemplateMeta | undefined> {
  const preferred = templateLanguage(name);
  return pickTemplateMeta(await fetchMsg91TemplateMeta(), name, preferred);
}

export async function listWhatsAppTemplates() {
  const rows = await fetchMsg91TemplateMeta();
  return TEMPLATE_CATALOG.map((entry) => {
    const name = entry.name();
    const fallbackLanguage = templateLanguage(name);
    const meta = pickTemplateMeta(rows, name, fallbackLanguage);
    return {
      key: entry.key,
      label: entry.label,
      audience: entry.audience,
      when: entry.when,
      name,
      language: meta?.language || fallbackLanguage,
      msg91Status: meta?.status || null,
      msg91BodyVars: meta?.bodyVariableCount ?? null,
      msg91Language: meta?.language || null,
    };
  });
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
  const sender = env.MSG91_WHATSAPP_NUMBER ? digits(env.MSG91_WHATSAPP_NUMBER) : "";
  const requested = [...new Set((Array.isArray(args.to) ? args.to : [args.to]).map(digits))].filter(
    (p) => p.length >= 10,
  );
  const to = requested.filter((p) => p !== sender);
  const meta = isWhatsAppConfigured() ? await resolveTemplateMeta(args.template) : undefined;
  const language = meta?.language || templateLanguage(args.template);
  const buttonUrlSuffix =
    meta?.urlButtonNeedsParam === false
      ? undefined
      : args.buttonUrlSuffix ||
        (meta?.urlButtonNeedsParam ? args.orderNumber || args.orderId : undefined);
  const base = {
    event: args.event,
    orderId: args.orderId,
    orderNumber: args.orderNumber,
    template: args.template,
    language,
    msg91Status: meta?.status,
    msg91BodyVars: meta?.bodyVariableCount,
    to: to.map(maskWaPhone),
    toCount: to.length,
    bodyParamCount: args.bodyParams.length,
    bodyParamLengths: args.bodyParams.map((p) => waText(p).length),
    hasButton: Boolean(buttonUrlSuffix),
    hasHeaderImage: Boolean(args.headerImageUrl),
    configured: isWhatsAppConfigured(),
    hasAuthKey: Boolean(waAuthKey()),
    usingWhatsAppAuthKey: Boolean(env.MSG91_WHATSAPP_AUTH_KEY),
    hasIntegratedNumber: Boolean(env.MSG91_WHATSAPP_NUMBER),
    namespaceSet: Boolean(env.MSG91_WHATSAPP_NAMESPACE),
    integratedNumber: env.MSG91_WHATSAPP_NUMBER ? maskWaPhone(env.MSG91_WHATSAPP_NUMBER) : undefined,
  };

  logger.info(base, "whatsapp send start");

  if (
    meta &&
    meta.bodyVariableCount > 0 &&
    meta.bodyVariableCount !== args.bodyParams.length
  ) {
    logger.warn(
      { ...base, expected: meta.bodyVariableCount, sent: args.bodyParams.length },
      "whatsapp body param count differs from MSG91 template",
    );
  }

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
    const onlyBusiness = requested.length > 0 && requested.every((p) => p === sender);
    logger.warn(
      { ...base, reason: onlyBusiness ? "business_number" : "no_recipient" },
      "whatsapp skipped — no recipient",
    );
    return {
      ok: false,
      skipped: true,
      reason: onlyBusiness
        ? "Don’t send to the business WhatsApp number itself. Use your personal phone."
        : "No recipient number.",
      to: requested.map(maskWaPhone),
    };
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
            components: templateComponents({ ...args, buttonUrlSuffix }),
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
      return {
        ok: false,
        reason: resultReason(msg91, res.status),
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
      return {
        ok: false,
        reason: resultReason(msg91, res.status),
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

