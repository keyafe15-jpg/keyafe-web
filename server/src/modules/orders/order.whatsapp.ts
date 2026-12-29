import type { Order, OrderItem, OrderStatus } from "@prisma/client";
import { prisma } from "../../config/db.js";
import { env } from "../../config/env.js";
import { isZeroExtraCharge } from "../../lib/extraCharge.js";
import {
  listWhatsAppTemplates,
  maskWaPhone,
  sendWhatsAppTemplate,
  staffWhatsAppRecipients,
  waText,
  type WhatsAppSendResult,
  type WhatsAppTemplateKey,
} from "../../lib/whatsapp.js";
import { logger } from "../../utils/logger.js";

type OrderForWhatsApp = Pick<
  Order,
  "id" | "orderNumber" | "customerName" | "customerPhone" | "fulfillment" | "total"
> & {
  items: Pick<
    OrderItem,
    | "deliveryDate"
    | "deliverySlotLabel"
    | "productName"
    | "sizeLabel"
    | "flavourName"
    | "messageOnCake"
    | "qty"
    | "unitPrice"
    | "lineTotal"
  >[];
};

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name.trim() || "there";
}

function rupees(total: unknown): string {
  return String(Math.round(Number(total)));
}

function formatDay(d: Date): string {
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/** One-line pickup / delivery summary for staff templates. */
export function fulfillmentLine(order: OrderForWhatsApp): string {
  if (order.fulfillment === "PICKUP") {
    const dated = order.items.find((i) => i.deliveryDate);
    if (dated?.deliveryDate) {
      const slot = dated.deliverySlotLabel ? ` ${dated.deliverySlotLabel}` : "";
      return `Pickup ${formatDay(dated.deliveryDate)}${slot}`;
    }
    return "Pickup";
  }
  const dated = order.items.find((i) => i.deliveryDate);
  if (dated?.deliveryDate) {
    const slot = dated.deliverySlotLabel ? ` ${dated.deliverySlotLabel}` : "";
    return `Delivery ${formatDay(dated.deliveryDate)}${slot}`;
  }
  return "Delivery";
}

/** Flattened kitchen-slip items for one WhatsApp body variable (no newlines). */
export function kitchenItemsLine(items: OrderForWhatsApp["items"]): string {
  const kitchen = items.filter((item) => !isZeroExtraCharge(item));
  const bits = kitchen.map((item, index) => {
    const size = item.sizeLabel?.trim() ?? "";
    const name = item.productName.trim();
    const title = [size, name].filter(Boolean).join(" ");
    const qty = item.qty || 1;
    const parts = [`${index + 1}. ${title} ×${qty}`];
    const flavour = item.flavourName?.trim();
    if (flavour && flavour.toLowerCase() !== name.toLowerCase()) {
      parts.push(`Flavour: ${flavour}`);
    }
    const message = item.messageOnCake?.trim();
    if (message && !/^(candles|toppers|add-?ons):/i.test(message)) {
      parts.push(`Message on cake: ${message}`);
    }
    return parts.join(" · ");
  });
  return waText(bits.join(" · "));
}

function staffKitchenBody(order: OrderForWhatsApp): string {
  const due = fulfillmentLine(order);
  const items = kitchenItemsLine(order.items);
  return waText(items ? `${due} · ${items}` : due);
}

/** Buyer only — never the gift recipient's delivery phone. */
function customerPhone(order: Pick<OrderForWhatsApp, "customerPhone">): string {
  return order.customerPhone;
}

async function extraStaffPhones(): Promise<string[]> {
  const settings = await prisma.businessSettings.findFirst({ select: { supportPhone: true } });
  return settings?.supportPhone ? [settings.supportPhone] : [];
}

export async function resolveStaffWhatsAppTo(): Promise<string[]> {
  return staffWhatsAppRecipients(await extraStaffPhones());
}

function waCtx(order: Pick<OrderForWhatsApp, "id" | "orderNumber">, event: string) {
  return { event, orderId: order.id, orderNumber: order.orderNumber };
}

function confirmBody(order: OrderForWhatsApp): string[] {
  return [firstName(order.customerName), order.orderNumber];
}

function staffNewBody(order: OrderForWhatsApp): string[] {
  return [order.orderNumber, staffKitchenBody(order)];
}

function updatedBody(order: OrderForWhatsApp, dueLine: string): string[] {
  const whatChanged = waText(
    `${fulfillmentLine(order)}. New total Rs.${rupees(order.total)}. ${dueLine}`,
  );
  return [firstName(order.customerName), order.orderNumber, whatChanged];
}

function cancelledCustomerBody(order: OrderForWhatsApp): string[] {
  return [firstName(order.customerName), order.orderNumber];
}

function cancelledStaffBody(order: OrderForWhatsApp, by: "customer" | "admin"): string[] {
  return [order.orderNumber, by === "customer" ? "Customer" : "Admin"];
}

export function templateBodyParams(
  key: WhatsAppTemplateKey,
  order: OrderForWhatsApp,
  extras: { dueLine?: string; by?: "customer" | "admin" } = {},
): string[] {
  switch (key) {
    case "order_confirm":
      return confirmBody(order);
    case "new_order_staff":
      return staffNewBody(order);
    case "order_updated":
      return updatedBody(order, extras.dueLine ?? "No extra to pay");
    case "order_cancelled":
      return cancelledCustomerBody(order);
    case "order_cancelled_staff":
      return cancelledStaffBody(order, extras.by ?? "admin");
  }
}

export async function sendCustomerOrderConfirmWhatsApp(
  order: OrderForWhatsApp,
): Promise<WhatsAppSendResult> {
  return sendWhatsAppTemplate({
    ...waCtx(order, "order_placed_customer"),
    to: customerPhone(order),
    template: env.WHATSAPP_TPL_ORDER_CONFIRM,
    bodyParams: confirmBody(order),
  });
}

export async function sendStaffNewOrderWhatsApp(
  order: OrderForWhatsApp,
): Promise<WhatsAppSendResult> {
  const to = await resolveStaffWhatsAppTo();
  if (to.length === 0) {
    logger.warn(
      { ...waCtx(order, "order_placed_staff"), reason: "no_staff_number" },
      "whatsapp staff skipped — no staff number",
    );
    return { ok: false, skipped: true, reason: "No staff number.", to: [] };
  }
  return sendWhatsAppTemplate({
    ...waCtx(order, "order_placed_staff"),
    to,
    template: env.WHATSAPP_TPL_NEW_ORDER_STAFF,
    bodyParams: staffNewBody(order),
    buttonUrlSuffix: order.orderNumber,
  });
}

export async function notifyOrderPlacedWhatsApp(order: OrderForWhatsApp) {
  logger.info(waCtx(order, "order_placed"), "whatsapp notify start");
  await Promise.all([
    sendCustomerOrderConfirmWhatsApp(order),
    sendStaffNewOrderWhatsApp(order),
  ]);
}

export async function sendOrderStatusWhatsApp(
  order: OrderForWhatsApp,
  status: Extract<OrderStatus, "OUT_FOR_DELIVERY" | "DELIVERED">,
) {
  logger.info(
    { ...waCtx(order, "order_status"), status, reason: "status_template_disabled" },
    "whatsapp skipped — out-for-delivery and delivered are not sent",
  );
}

export async function sendCustomerOrderUpdatedWhatsApp(
  order: OrderForWhatsApp,
  extras: { dueLine: string },
): Promise<WhatsAppSendResult> {
  return sendWhatsAppTemplate({
    ...waCtx(order, "order_updated_customer"),
    to: customerPhone(order),
    template: env.WHATSAPP_TPL_ORDER_UPDATED,
    bodyParams: updatedBody(order, extras.dueLine),
  });
}

export async function notifyOrderUpdatedWhatsApp(
  order: OrderForWhatsApp,
  extras: { dueLine: string },
) {
  logger.info(waCtx(order, "order_updated"), "whatsapp notify start");
  await sendCustomerOrderUpdatedWhatsApp(order, extras);
}

export async function sendCustomerOrderCancelledWhatsApp(
  order: OrderForWhatsApp,
): Promise<WhatsAppSendResult> {
  return sendWhatsAppTemplate({
    ...waCtx(order, "order_cancelled_customer"),
    to: customerPhone(order),
    template: env.WHATSAPP_TPL_CANCELLED,
    bodyParams: cancelledCustomerBody(order),
    buttonUrlSuffix: order.orderNumber,
  });
}

export async function sendStaffOrderCancelledWhatsApp(
  order: OrderForWhatsApp,
  by: "customer" | "admin",
): Promise<WhatsAppSendResult> {
  const staff = await resolveStaffWhatsAppTo();
  if (staff.length === 0) {
    logger.warn(
      { ...waCtx(order, "order_cancelled_staff"), reason: "no_staff_number" },
      "whatsapp staff skipped — no staff number",
    );
    return { ok: false, skipped: true, reason: "No staff number.", to: [] };
  }
  return sendWhatsAppTemplate({
    ...waCtx(order, "order_cancelled_staff"),
    to: staff,
    template: env.WHATSAPP_TPL_CANCELLED_STAFF,
    bodyParams: cancelledStaffBody(order, by),
    buttonUrlSuffix: order.orderNumber,
  });
}

export async function notifyOrderCancelledWhatsApp(
  order: OrderForWhatsApp,
  by: "customer" | "admin",
) {
  logger.info({ ...waCtx(order, "order_cancelled"), by }, "whatsapp notify start");
  await Promise.all([
    sendCustomerOrderCancelledWhatsApp(order),
    sendStaffOrderCancelledWhatsApp(order, by),
  ]);
}

const STAFF_TEMPLATE_KEYS = new Set<WhatsAppTemplateKey>([
  "new_order_staff",
  "order_cancelled_staff",
]);

function whatsappTestOrder(customerPhone: string): OrderForWhatsApp {
  return {
    id: "wa-test",
    orderNumber: "KEY-TEST-000",
    customerName: "Test",
    customerPhone,
    fulfillment: "PICKUP",
    total: 1850 as unknown as OrderForWhatsApp["total"],
    items: [
      {
        deliveryDate: new Date(Date.UTC(2026, 11, 30)),
        deliverySlotLabel: "6-8pm",
        productName: "Black Forest",
        sizeLabel: "1kg",
        flavourName: "Classic",
        messageOnCake: null,
        qty: 1,
        unitPrice: 1850 as unknown as OrderForWhatsApp["items"][number]["unitPrice"],
        lineTotal: 1850 as unknown as OrderForWhatsApp["items"][number]["lineTotal"],
      },
    ],
  };
}

export async function listOrderWhatsAppTemplates() {
  const [templates, staffTo] = await Promise.all([
    listWhatsAppTemplates(),
    resolveStaffWhatsAppTo(),
  ]);
  const fixture = whatsappTestOrder("919000000000");
  return {
    staffTo: staffTo.map(maskWaPhone),
    templates: templates.map((row) => ({
      ...row,
      bodyParamCount: templateBodyParams(row.key, fixture, {
        dueLine: "No extra to pay",
        by: "admin",
      }).length,
    })),
  };
}

/** Same send path as a real order. Staff templates go to every staff number. */
export async function sendWhatsAppTemplateTest(
  key: WhatsAppTemplateKey,
  customerPhone: string,
): Promise<WhatsAppSendResult> {
  const order = whatsappTestOrder(customerPhone);
  switch (key) {
    case "order_confirm":
      return sendCustomerOrderConfirmWhatsApp(order);
    case "new_order_staff":
      return sendStaffNewOrderWhatsApp(order);
    case "order_updated":
      return sendCustomerOrderUpdatedWhatsApp(order, { dueLine: "No extra to pay" });
    case "order_cancelled":
      return sendCustomerOrderCancelledWhatsApp(order);
    case "order_cancelled_staff":
      return sendStaffOrderCancelledWhatsApp(order, "admin");
  }
}

export function isStaffWhatsAppTemplate(key: WhatsAppTemplateKey): boolean {
  return STAFF_TEMPLATE_KEYS.has(key);
}
