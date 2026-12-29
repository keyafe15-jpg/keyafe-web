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

function waCtx(order: Pick<OrderForWhatsApp, "id" | "orderNumber">, event: string) {
  return { event, orderId: order.id, orderNumber: order.orderNumber };
}

export async function notifyOrderPlacedWhatsApp(order: OrderForWhatsApp) {
  logger.info(waCtx(order, "order_placed"), "whatsapp notify start");
  await Promise.all([
    sendWhatsAppTemplate({
      ...waCtx(order, "order_placed_customer"),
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
    logger.warn(
      { ...waCtx(order, "order_placed_staff"), reason: "no_staff_number" },
      "whatsapp staff skipped — no staff number",
    );
    return;
  }
  await sendWhatsAppTemplate({
    ...waCtx(order, "order_placed_staff"),
    to,
    template: env.WHATSAPP_TPL_NEW_ORDER_STAFF,
    bodyParams: [order.orderNumber, staffKitchenBody(order)],
    buttonUrlSuffix: order.orderNumber,
  });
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

export async function notifyOrderUpdatedWhatsApp(
  order: OrderForWhatsApp,
  extras: { dueLine: string },
) {
  logger.info(waCtx(order, "order_updated"), "whatsapp notify start");
  const whatChanged = waText(
    `${fulfillmentLine(order)}. New total Rs.${rupees(order.total)}. ${extras.dueLine}`,
  );
  await sendWhatsAppTemplate({
    ...waCtx(order, "order_updated_customer"),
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
  logger.info({ ...waCtx(order, "order_cancelled"), by }, "whatsapp notify start");
  const who = by === "customer" ? "Customer" : "Admin";
  const staff = staffWhatsAppRecipients(await extraStaffPhones());
  await Promise.all([
    sendWhatsAppTemplate({
      ...waCtx(order, "order_cancelled_customer"),
      to: customerPhone(order),
      template: env.WHATSAPP_TPL_CANCELLED,
      bodyParams: [firstName(order.customerName), order.orderNumber],
    }),
    staff.length === 0
      ? Promise.resolve(
          logger.warn(
            { ...waCtx(order, "order_cancelled_staff"), reason: "no_staff_number" },
            "whatsapp staff skipped — no staff number",
          ),
        )
      : sendWhatsAppTemplate({
          ...waCtx(order, "order_cancelled_staff"),
          to: staff,
          template: env.WHATSAPP_TPL_CANCELLED_STAFF,
          bodyParams: [order.orderNumber, who],
          buttonUrlSuffix: order.orderNumber,
        }),
  ]);
}
