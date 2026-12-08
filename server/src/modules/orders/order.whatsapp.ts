import type { Order, OrderItem, OrderStatus } from "@prisma/client";
import { prisma } from "../../config/db.js";
import { env } from "../../config/env.js";
import { isZeroExtraCharge } from "../../lib/extraCharge.js";
import { sendWhatsAppTemplate, staffWhatsAppRecipients, waText } from "../../lib/whatsapp.js";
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

function customerViewOrderSuffix(order: Pick<OrderForWhatsApp, "id">): string {
  return `${order.id}/success`;
}

async function extraStaffPhones(): Promise<string[]> {
  const settings = await prisma.businessSettings.findFirst({ select: { supportPhone: true } });
  return settings?.supportPhone ? [settings.supportPhone] : [];
}

export async function notifyOrderPlacedWhatsApp(order: OrderForWhatsApp) {
  await Promise.all([
    sendWhatsAppTemplate({
      to: customerPhone(order),
      template: env.WHATSAPP_TPL_ORDER_CONFIRM,
      bodyParams: [firstName(order.customerName), order.orderNumber],
      buttonUrlSuffix: customerViewOrderSuffix(order),
    }),
    sendStaffNewOrderWhatsApp(order, await extraStaffPhones()),
  ]);
}

async function sendStaffNewOrderWhatsApp(order: OrderForWhatsApp, extraStaff: string[]) {
  const to = staffWhatsAppRecipients(extraStaff);
  if (to.length === 0) {
    logger.warn({ orderId: order.id }, "whatsapp staff skipped — no staff number");
    return;
  }
  const template = env.WHATSAPP_TPL_NEW_ORDER_STAFF;
  const usingConfirm = template === env.WHATSAPP_TPL_ORDER_CONFIRM;
  await sendWhatsAppTemplate({
    to,
    template,
    bodyParams: usingConfirm
      ? ["team", order.orderNumber]
      : [order.orderNumber, staffKitchenBody(order)],
    buttonUrlSuffix: usingConfirm ? customerViewOrderSuffix(order) : order.orderNumber,
  });
}

export async function sendOrderStatusWhatsApp(
  _order: OrderForWhatsApp,
  status: Extract<OrderStatus, "OUT_FOR_DELIVERY" | "DELIVERED">,
) {
  logger.info({ status }, "whatsapp skipped — out-for-delivery and delivered are not sent");
}

export async function notifyOrderUpdatedWhatsApp(
  order: OrderForWhatsApp,
  extras: { dueLine: string },
) {
  const whatChanged = waText(
    `${fulfillmentLine(order)}. New total Rs.${rupees(order.total)}. ${extras.dueLine}`,
  );
  await sendWhatsAppTemplate({
    to: customerPhone(order),
    template: env.WHATSAPP_TPL_ORDER_UPDATED,
    bodyParams: [firstName(order.customerName), order.orderNumber, whatChanged],
    buttonUrlSuffix: customerViewOrderSuffix(order),
  });
}

export async function notifyOrderCancelledWhatsApp(
  order: OrderForWhatsApp,
  by: "customer" | "admin",
) {
  const who = by === "customer" ? "Customer" : "Admin";
  const staff = staffWhatsAppRecipients(await extraStaffPhones());
  await Promise.all([
    sendWhatsAppTemplate({
      to: customerPhone(order),
      template: env.WHATSAPP_TPL_CANCELLED,
      bodyParams: [firstName(order.customerName), order.orderNumber],
    }),
    staff.length === 0
      ? Promise.resolve(
          logger.warn({ orderId: order.id }, "whatsapp staff skipped — no staff number"),
        )
      : sendWhatsAppTemplate({
          to: staff,
          template: env.WHATSAPP_TPL_CANCELLED_STAFF,
          bodyParams: [order.orderNumber, who],
          buttonUrlSuffix: order.orderNumber,
        }),
  ]);
}
