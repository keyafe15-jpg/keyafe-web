import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().url().default("http://localhost:5173"),
  ADMIN_ORIGIN: z.string().url().default("http://localhost:5175"),
  DATABASE_URL: z.string().min(1),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),

  // Storage
  STORAGE_PROVIDER: z.enum(["local", "r2", "s3", "cloudinary"]).default("local"),
  UPLOAD_DIR: z.string().default("./uploads"),
  PUBLIC_BASE_URL: z.string().url().default("http://localhost:4000"),
  UPLOAD_TOKEN_SECRET: z
    .string()
    .min(16, "UPLOAD_TOKEN_SECRET must be at least 16 chars")
    .default("dev-only-upload-secret-change-me"),
  UPLOAD_MAX_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(12 * 1024 * 1024),
  // Hero slider videos only. Nginx client_max_body_size must be at least this.
  UPLOAD_MAX_VIDEO_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(40 * 1024 * 1024),

  // Email — SMTP (Gmail app password recommended). If SMTP_USER/PASS are
  // missing, emails are only logged so dev flows keep working.
  SMTP_HOST: z.string().default("smtp.gmail.com"),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_SECURE: z
    .string()
    .default("true")
    .transform((v) => v === "true"),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default("Keyafe Foods <keyafe15@gmail.com>"),

  // Web Push (VAPID). If either key is missing, push endpoints stay
  // functional but sendPushToAll() no-ops with a warning.
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default("mailto:admin@keyafe.in"),

  // WhatsApp via MSG91. Configured when MSG91_AUTH_KEY + MSG91_WHATSAPP_NUMBER
  // (integrated sender, digits only e.g. 917003416278). WHATSAPP_STAFF_TO is
  // comma-separated mobiles for 2 staff plus owners (same people as call alerts).
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_STAFF_TO: z.string().optional(),
  WHATSAPP_TEMPLATE_LANG: z.string().default("en"),
  WHATSAPP_TPL_CONFIRM_LANG: z.string().default("en_US"),
  WHATSAPP_TPL_ORDER_CONFIRM: z.string().default("keyafe_order_confirmation"),
  WHATSAPP_TPL_NEW_ORDER_STAFF: z.string().default("keyafe_new_order_staff"),
  WHATSAPP_TPL_OUT_FOR_DELIVERY: z.string().default("keyafe_out_for_delivery"),
  WHATSAPP_TPL_DELIVERED: z.string().default("keyafe_order_delivered"),
  WHATSAPP_TPL_CANCELLED: z.string().default("keyafe_order_cancelled"),
  WHATSAPP_TPL_CANCELLED_STAFF: z.string().default("keyafe_order_cancelled_staff"),
  WHATSAPP_TPL_ORDER_UPDATED: z.string().default("keyafe_order_updated"),

  // MSG91 SMS OTP — all three required for real delivery. If any are missing,
  // send-otp falls back to the dev stub (OTP in API response / logs only).
  MSG91_AUTH_KEY: z.string().optional(),
  MSG91_SENDER_ID: z.string().optional(),
  MSG91_OTP_TEMPLATE_ID: z.string().optional(),
  /** Optional WhatsApp-capable authkey. OTP keys are often a different usecase. */
  MSG91_WHATSAPP_AUTH_KEY: z.string().optional(),
  /** Integrated WhatsApp number in MSG91 (country code + number, no plus). */
  MSG91_WHATSAPP_NUMBER: z.string().optional(),
  MSG91_WHATSAPP_NAMESPACE: z.string().optional(),

  // Cashfree Payment Gateway. Online payment is offered only when both keys are
  // set; the secret also signs webhooks. Use sandbox keys until go-live.
  CASHFREE_APP_ID: z.string().optional(),
  CASHFREE_SECRET_KEY: z.string().optional(),
  CASHFREE_ENV: z.enum(["sandbox", "production"]).default("sandbox"),

  // Gemini (AI Studio). Staff copy suggestions in admin. Leave blank to
  // disable — Suggest returns 502; saves never depend on it.
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),

  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 chars")
    .default("dev-secret-keyafe-please-change-me-2026"),
  JWT_EXPIRES_IN: z.string().default("7d"),

  /** Set by release deploy (e.g. v1.2.3). Optional in local/dev. */
  APP_VERSION: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
