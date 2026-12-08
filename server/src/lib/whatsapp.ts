import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

const MSG91_WA_BULK_URL =
  "https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/";

function digits(phone: string): string {
  const raw = phone.replace(/\D/g, "");
  if (raw.length === 10) return `91${raw}`;
  return raw;
}

export function isWhatsAppConfigured(): boolean {
  return Boolean(env.MSG91_AUTH_KEY && env.MSG91_WHATSAPP_NUMBER);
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
 * never thrown.
 *
 * Never pass `order.deliveryPhone` when `order.isSurpriseGift` is true —
 * notify the buyer (`customerPhone`) only.
 */
export async function sendWhatsAppTemplate(args: {
  to: string | string[];
  template: string;
  bodyParams: string[];
  buttonUrlSuffix?: string;
  headerImageUrl?: string;
}): Promise<void> {
  const to = [...new Set((Array.isArray(args.to) ? args.to : [args.to]).map(digits))].filter(
    (p) => p.length >= 10,
  );

  if (!isWhatsAppConfigured()) {
    logger.info(
      { to, template: args.template, preview: args.bodyParams.join(" · ").slice(0, 160) },
      "whatsapp skipped (MSG91_AUTH_KEY / MSG91_WHATSAPP_NUMBER not set)",
    );
    return;
  }

  if (to.length === 0) {
    logger.warn({ template: args.template }, "whatsapp skipped — no recipient");
    return;
  }

  const language = templateLanguage(args.template);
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
          : { namespace: null }),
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
      headers: {
        "Content-Type": "application/json",
        authkey: env.MSG91_AUTH_KEY!,
      },
      body: JSON.stringify(body),
    });
    const rawText = await res.text().catch(() => "");
    let payload: { type?: string; message?: string } = {};
    try {
      payload = rawText ? (JSON.parse(rawText) as typeof payload) : {};
    } catch {
      payload = { message: rawText.slice(0, 300) };
    }

    if (!res.ok || payload.type === "error") {
      logger.error(
        {
          to,
          status: res.status,
          detail: payload.message ?? rawText.slice(0, 300),
          template: args.template,
          language,
        },
        "whatsapp send failed",
      );
      return;
    }

    logger.info(
      { to, template: args.template, language, type: payload.type, message: payload.message },
      "whatsapp sent",
    );
  } catch (err) {
    logger.error({ err, to, template: args.template }, "whatsapp send failed");
  }
}
