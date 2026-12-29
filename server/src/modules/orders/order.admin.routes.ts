import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../config/db.js";
import { HttpError } from "../../utils/httpError.js";
import { Prisma } from "@prisma/client";
import type { OrderStatus, PaymentStatus, PaymentMode } from "@prisma/client";
import { getOrderById, getOrderByNumber } from "./order.service.js";
import { cancelOrderAsAdmin } from "./order.cancel.js";
import { notifyOrderUpdated } from "./order.notify.js";
import { sendOrderStatusWhatsApp } from "./order.whatsapp.js";
import {
  editOrderItems,
  editOrderItemsSchema,
  reorderOrderItems,
  reorderOrderItemsSchema,
} from "./order.edit-items.js";
import { updateBuyerGst, updateBuyerGstSchema } from "./order.buyer-gst.js";
import { deleteOrder, deleteOrderSchema } from "./order.delete.js";
import { buildInvoicePdf, ensureInvoiceNumber, sendInvoiceEmail } from "./invoice.service.js";
import { logger } from "../../utils/logger.js";
import { buildGstExport } from "./gst-export.service.js";
import { buildOrdersBackup, importOrdersBackup } from "./orders-backup.service.js";
import { buildChallanPdf } from "./challan.service.js";
import {
  buildCreditNotePdf,
  creditLimits,
  issueCreditNote,
  issueCreditNoteSchema,
  orderMoney,
  voidCreditNote,
  voidCreditNoteSchema,
} from "./credit-note.service.js";
import { onlineRefundable, syncPendingRefunds } from "../payments/refund.service.js";
import {
  getCollectionsSummary,
  getPendingCollections,
  parseCollectionsQuery,
  parsePendingQuery,
} from "./order.collections.js";
import {
  getPlatformPayoutTotals,
  payoutsByDay,
  payoutSumBetween,
} from "../finance/payout.service.js";
import multer from "multer";

import { assertKitchenOpenOn } from "../store/store.service.js";
import { orderEvents, type NewOrderEvent, type OrderCancelledEvent } from "../../lib/events.js";
import {
  MAX_ORDER_PAYMENTS,
  MAX_PAYMENT_SCREENSHOTS,
  OFFLINE_PAYMENT_METHODS,
} from "../../lib/paymentLabel.js";
import {
  addOrderPayment,
  adjustCashLineForAdvance,
  orderPaymentInputSchema,
  removeOrderPayment,
  replaceOrderPayments,
} from "./order-payments.js";
import { istDayOf, istDayStart, istToday } from "../../lib/time.js";
import {
  createBooksPayer,
  listBooksPayers,
  resolvePayer,
  syncOrderDeliveryExpense,
} from "../finance/purchase.service.js";
import {
  requirePermission,
  staffHasPermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";

export const adminOrderRouter = Router();

const ORDER_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "IN_KITCHEN",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const satisfies readonly OrderStatus[];

/**
 * A `YYYY-MM-DD` day as sent by `<input type="date">`, resolved to midnight
 * UTC — the same form delivery dates are stored in, whatever the server's
 * timezone. The refine rejects rollovers like 2026-02-31, which the regex
 * alone would let through and Date would silently turn into March 3rd.
 */
const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
  .superRefine((value, ctx) => {
    const [y, m, d] = value.split("-").map(Number);
    const parsed = new Date(Date.UTC(y!, m! - 1, d!));
    if (
      parsed.getUTCFullYear() !== y ||
      parsed.getUTCMonth() !== m! - 1 ||
      parsed.getUTCDate() !== d
    ) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Not a real date" });
    }
  })
  .transform((value) => {
    const [y, m, d] = value.split("-").map(Number);
    return new Date(Date.UTC(y!, m! - 1, d!));
  });

const DAY_MS = 24 * 60 * 60 * 1000;
const nextDay = (day: Date) => new Date(day.getTime() + DAY_MS);

/** Blank query params mean "unset" rather than "match the empty string". */
const optionalText = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

/** A comma-separated `?excludeStatus=DELIVERED,CANCELLED` list. */
const statusListParam = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.enum(ORDER_STATUSES)))
  .optional();

export const listQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  deliveryFrom: isoDay.optional(),
  deliveryTo: isoDay.optional(),
  search: optionalText,
  excludeStatus: statusListParam,
  panIndia: z
    .enum(["0", "1", "true", "false"])
    .transform((value) => value === "1" || value === "true")
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  // Capped so a client can't ask for the whole table in one request. The
  // admin's board and pan-India views already request exactly 100.
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

type OrderListQuery = z.infer<typeof listQuerySchema>;

const analyticsQuerySchema = z.object({
  from: isoDay.optional(),
  to: isoDay.optional(),
});

// The schedule lists delivery events rather than orders, so its unit is a
// (order, delivery date, slot) group and `dir` sorts by that date.
export const scheduleQuerySchema = z.object({
  deliveryFrom: isoDay.optional(),
  deliveryTo: isoDay.optional(),
  status: z.enum(ORDER_STATUSES).optional(),
  excludeStatus: statusListParam,
  search: optionalText,
  dir: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

const ADDRESS_KEYS = ["line1", "line2", "landmark", "area", "city", "pincode"] as const;

function addressField(addr: unknown, key: (typeof ADDRESS_KEYS)[number]): string | null {
  if (!addr || typeof addr !== "object") return null;
  const value = (addr as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function compactDeliveryAddress(addr: unknown) {
  return {
    line1: addressField(addr, "line1"),
    line2: addressField(addr, "line2"),
    landmark: addressField(addr, "landmark"),
    area: addressField(addr, "area"),
    city: addressField(addr, "city"),
    pincode: addressField(addr, "pincode"),
  };
}

/**
 * The requested delivery window, or null when no range was given. Shared by
 * the order `where` and the nested item selection so the summary an order
 * carries describes the window that matched it.
 */
function deliveryDateFilter(
  opts: Pick<OrderListQuery, "deliveryFrom" | "deliveryTo">,
): { gte?: Date; lt?: Date } | null {
  const filter: { gte?: Date; lt?: Date } = {};
  if (opts.deliveryFrom) {
    filter.gte = opts.deliveryFrom;
  }
  if (opts.deliveryTo) {
    // `deliveryTo` is inclusive, so the exclusive bound is the next midnight.
    filter.lt = nextDay(opts.deliveryTo);
  }
  return filter.gte || filter.lt ? filter : null;
}

/** Free-text match across the order's own fields and the products on it. */
function orderSearchOr(q: string): Prisma.OrderWhereInput[] {
  return [
    { orderNumber: { contains: q, mode: "insensitive" } },
    { customerName: { contains: q, mode: "insensitive" } },
    { customerCompanyName: { contains: q, mode: "insensitive" } },
    { customerPhone: { contains: q, mode: "insensitive" } },
    { customerEmail: { contains: q, mode: "insensitive" } },
    { items: { some: { productName: { contains: q, mode: "insensitive" } } } },
  ];
}

// Takes the parsed query, so statuses are known-valid enum members and the
// dates are already real Dates; no re-validation needed here.
function buildAdminOrderListWhere(opts: OrderListQuery): Record<string, unknown> | undefined {
  const and: Record<string, unknown>[] = [];

  if (opts.status) {
    and.push({ status: opts.status });
  }

  if (opts.excludeStatus && opts.excludeStatus.length > 0) {
    and.push({ status: { notIn: opts.excludeStatus } });
  }

  const dateFilter = deliveryDateFilter(opts);
  if (dateFilter) {
    and.push({ items: { some: { deliveryDate: dateFilter } } });
  }

  if (opts.panIndia) {
    and.push({
      items: {
        some: {},
        every: { deliveryDate: null },
      },
    });
  }

  if (opts.search) {
    and.push({ OR: orderSearchOr(opts.search) });
  }

  if (and.length === 0) return undefined;
  if (and.length === 1) return and[0];
  return { AND: and };
}

adminOrderRouter.get("/", requirePermission("orders.read"), async (req, res) => {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    throw HttpError.badRequest("Invalid filters", parsed.error.flatten());
  }
  const { page, pageSize } = parsed.data;

  const whereClause = buildAdminOrderListWhere(parsed.data);
  // An order matches on *some* item in the window, so the items it carries
  // are scoped to that same window. Otherwise an order with cakes on the
  // 15th and the 17th, listed for the 17th, would summarise as the 15th.
  const itemWindow = deliveryDateFilter(parsed.data);

  const [total, rows] = await Promise.all([
    prisma.order.count({ where: whereClause }),
    prisma.order.findMany({
      where: whereClause,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        orderNumber: true,
        customerName: true,
        customerCompanyName: true,
        customerPhone: true,
        customerEmail: true,
        recipientName: true,
        deliveryPhone: true,
        isSurpriseGift: true,
        fulfillment: true,
        subtotal: true,
        deliveryFee: true,
        total: true,
        status: true,
        paymentStatus: true,
        paymentMethod: true,
        paymentMode: true,
        advanceAmount: true,
        paymentScreenshotUrls: true,
        payments: {
          select: {
            id: true,
            method: true,
            amount: true,
            screenshotUrl: true,
            createdAt: true,
            receivedById: true,
            receivedBy: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: "asc" },
        },
        paidAt: true,
        source: true,
        createdAt: true,
        deliveryAddress: true,
        _count: { select: { items: true } },
        items: {
          ...(itemWindow ? { where: { deliveryDate: itemWindow } } : {}),
          select: {
            id: true,
            productName: true,
            productImage: true,
            sizeLabel: true,
            flavourName: true,
            qty: true,
            messageOnCake: true,
            instructions: true,
            description: true,
            referenceImageUrl: true,
            deliveryDate: true,
            deliverySlotKey: true,
            deliverySlotLabel: true,
          },
          orderBy: [{ sortOrder: "asc" }, { deliveryDate: "asc" }],
        },
      },
    }),
  ]);

  res.json({
    items: rows.map((r) => ({
      id: r.id,
      orderNumber: r.orderNumber,
      customerName: r.customerName,
      customerCompanyName: r.customerCompanyName,
      customerPhone: r.customerPhone,
      customerEmail: r.customerEmail,
      recipientName: r.recipientName,
      deliveryPhone: r.deliveryPhone,
      isSurpriseGift: r.isSurpriseGift,
      fulfillment: r.fulfillment,
      subtotal: r.subtotal,
      deliveryFee: r.deliveryFee,
      total: r.total,
      status: r.status,
      paymentStatus: r.paymentStatus,
      paymentMethod: r.paymentMethod,
      paymentMode: r.paymentMode,
      advanceAmount: r.advanceAmount,
      paymentScreenshotUrls: r.paymentScreenshotUrls,
      payments: r.payments,
      paidAt: r.paidAt,
      source: r.source,
      createdAt: r.createdAt,
      itemCount: r._count.items,
      earliestDelivery: r.items[0]?.deliveryDate ?? null,
      earliestSlotLabel: r.items[0]?.deliverySlotLabel ?? null,
      isPanIndia: r.items.length > 0 && r.items.every((i) => !i.deliveryDate),
      ...compactDeliveryAddress(r.deliveryAddress),
      items: r.items,
    })),
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
});

// Delivery events, not orders: one entry per (order, delivery date, slot), so
// an order with items on two dates is listed under each of them. Declared
// above the `/:idOrNumber` routes so "schedule" isn't matched as an id.
adminOrderRouter.get("/schedule", requirePermission("orders.read"), async (req, res) => {
  const parsed = scheduleQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    throw HttpError.badRequest("Invalid filters", parsed.error.flatten());
  }
  const { deliveryFrom, deliveryTo, status, excludeStatus, search, dir, page, pageSize } =
    parsed.data;

  // Without an explicit lower bound the tab opens as a forward-looking prep
  // queue rather than replaying the whole delivery history. Free-text search
  // skips that default so matches outside "today onward" still appear.
  const from = deliveryFrom ?? (search ? null : istToday());
  const deliveryDate: Prisma.DateTimeNullableFilter = { not: null };
  if (from) {
    deliveryDate.gte = from;
  }
  if (deliveryTo) {
    deliveryDate.lt = nextDay(deliveryTo);
  }

  // Kept as an AND list so `status` and `excludeStatus` can both apply.
  const orderAnd: Prisma.OrderWhereInput[] = [];
  if (status) orderAnd.push({ status });
  if (excludeStatus && excludeStatus.length > 0) {
    orderAnd.push({ status: { notIn: excludeStatus } });
  }
  if (search) orderAnd.push({ OR: orderSearchOr(search) });

  const where: Prisma.OrderItemWhereInput = {
    deliveryDate,
    ...(orderAnd.length > 0 ? { order: { AND: orderAnd } } : {}),
  };

  // `by` is inlined in both calls rather than shared: Prisma infers the shape
  // of `_count`/`_sum` from the array literal.
  const [allGroups, groups] = await Promise.all([
    // Counting groups needs the grouping itself; `_count` would count rows.
    // Cheap here because the result is one row per delivery event.
    prisma.orderItem.groupBy({
      by: ["orderId", "deliveryDate", "deliverySlotKey"],
      where,
    }),
    prisma.orderItem.groupBy({
      by: ["orderId", "deliveryDate", "deliverySlotKey"],
      where,
      orderBy: [{ deliveryDate: dir }, { deliverySlotKey: "asc" }, { orderId: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      _count: { _all: true },
      _sum: { qty: true },
    }),
  ]);
  const total = allGroups.length;

  const rows =
    groups.length === 0
      ? []
      : await prisma.orderItem.findMany({
          where: {
            OR: groups.map((g) => ({
              orderId: g.orderId,
              deliveryDate: g.deliveryDate,
              deliverySlotKey: g.deliverySlotKey,
            })),
          },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            orderId: true,
            deliveryDate: true,
            deliverySlotKey: true,
            deliverySlotLabel: true,
            productName: true,
            productImage: true,
            sizeLabel: true,
            flavourName: true,
            qty: true,
            messageOnCake: true,
            instructions: true,
            description: true,
            referenceImageUrl: true,
            order: {
              select: {
                id: true,
                orderNumber: true,
                customerName: true,
                customerCompanyName: true,
                customerPhone: true,
                status: true,
                paymentStatus: true,
                fulfillment: true,
                source: true,
                isSurpriseGift: true,
                total: true,
                deliveryAddress: true,
              },
            },
          },
        });

  const groupKey = (orderId: string, date: Date | null, slotKey: string | null) =>
    `${orderId}|${date ? date.toISOString() : ""}|${slotKey ?? ""}`;

  const byGroup = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = groupKey(row.orderId, row.deliveryDate, row.deliverySlotKey);
    const bucket = byGroup.get(key);
    if (bucket) bucket.push(row);
    else byGroup.set(key, [row]);
  }

  res.json({
    items: groups.map((g) => {
      const key = groupKey(g.orderId, g.deliveryDate, g.deliverySlotKey);
      const lines = byGroup.get(key) ?? [];
      const order = lines[0]?.order ?? null;
      return {
        key,
        deliveryDate: g.deliveryDate,
        deliverySlotKey: g.deliverySlotKey,
        deliverySlotLabel: lines[0]?.deliverySlotLabel ?? null,
        itemCount: g._count._all,
        totalQty: g._sum.qty ?? 0,
        order: order && {
          id: order.id,
          orderNumber: order.orderNumber,
          customerName: order.customerName,
          customerCompanyName: order.customerCompanyName,
          customerPhone: order.customerPhone,
          status: order.status,
          paymentStatus: order.paymentStatus,
          fulfillment: order.fulfillment,
          source: order.source,
          isSurpriseGift: order.isSurpriseGift,
          // The whole order's money, not this event's. Never sum it across
          // entries or a two-date order gets counted twice.
          orderTotal: order.total,
          ...compactDeliveryAddress(order.deliveryAddress),
        },
        items: lines.map((l) => ({
          id: l.id,
          productName: l.productName,
          productImage: l.productImage,
          sizeLabel: l.sizeLabel,
          flavourName: l.flavourName,
          qty: l.qty,
          messageOnCake: l.messageOnCake,
          instructions: l.instructions,
          description: l.description,
          referenceImageUrl: l.referenceImageUrl,
        })),
      };
    }),
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
});

adminOrderRouter.get("/counts", requirePermission("orders.read"), async (_req, res) => {
  const grouped = await prisma.order.groupBy({
    by: ["status"],
    _count: { _all: true },
  });
  const counts: Record<string, number> = {};
  for (const s of ORDER_STATUSES) counts[s] = 0;
  for (const g of grouped) counts[g.status] = g._count._all;
  counts.ALL = Object.values(counts).reduce((a, b) => a + b, 0);
  res.json(counts);
});

adminOrderRouter.get("/analytics", requirePermission("dashboard.read"), async (req, res) => {
  // Days are India days; orders are instants, so each day spans its IST hours.
  const today = istToday();
  const monthFirst = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));

  const parsed = analyticsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    throw HttpError.badRequest("Invalid date range", parsed.error.flatten());
  }

  // Defaults are month-to-date, so they depend on "now" and can't live in the
  // schema.
  const rangeFrom = parsed.data.from ?? monthFirst;
  const rangeTo = parsed.data.to ?? today;

  if (rangeFrom > rangeTo) {
    throw HttpError.badRequest("From date must be before or equal to To date.");
  }

  const monthWindow = { gte: istDayStart(monthFirst), lt: istDayStart(nextDay(today)) };
  const rangeWindow = { gte: istDayStart(rangeFrom), lt: istDayStart(nextDay(rangeTo)) };

  // Active credit notes, counted against their order's date like the sale.
  const creditsFor = (createdAt?: Prisma.DateTimeFilter) =>
    prisma.creditNote.aggregate({
      where: { voidedAt: null, ...(createdAt ? { order: { createdAt } } : {}) },
      _sum: { amount: true, cgstAmount: true, sgstAmount: true, igstAmount: true },
    });

  const [
    allTime,
    thisMonth,
    selectedRange,
    chartRows,
    allTimeCredits,
    monthCredits,
    rangeCredits,
    allTimePayouts,
    monthPayouts,
    rangePayouts,
    chartPayouts,
  ] = await Promise.all([
    prisma.order.aggregate({
      _count: { id: true },
      _sum: {
        total: true,
        cgstAmount: true,
        sgstAmount: true,
        igstAmount: true,
      },
    }),
    prisma.order.aggregate({
      where: { createdAt: monthWindow },
      _count: { id: true },
      _sum: {
        total: true,
        cgstAmount: true,
        sgstAmount: true,
        igstAmount: true,
      },
    }),
    prisma.order.aggregate({
      where: { createdAt: rangeWindow },
      _count: { id: true },
      _sum: {
        total: true,
        cgstAmount: true,
        sgstAmount: true,
        igstAmount: true,
      },
    }),
    prisma.order.findMany({
      where: { createdAt: rangeWindow },
      select: {
        createdAt: true,
        total: true,
        creditNotes: { where: { voidedAt: null }, select: { amount: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
    creditsFor(),
    creditsFor(monthWindow),
    creditsFor(rangeWindow),
    getPlatformPayoutTotals(),
    payoutSumBetween(monthFirst, nextDay(today)),
    payoutSumBetween(rangeFrom, nextDay(rangeTo)),
    payoutsByDay(rangeFrom, nextDay(rangeTo)),
  ]);

  const toSafeNumber = (value: unknown): number => {
    if (value == null) return 0;

    if (typeof value === "number" && Number.isFinite(value)) return value;

    if (typeof value === "string") {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : 0;
    }

    if (typeof value === "object") {
      const candidate = value as {
        toNumber?: () => number;
        toString?: () => string;
      };
      if (typeof candidate.toNumber === "function") {
        const parsed = candidate.toNumber();
        return Number.isFinite(parsed) ? parsed : 0;
      }

      if (typeof candidate.toString === "function") {
        const parsed = Number(candidate.toString());
        return Number.isFinite(parsed) ? parsed : 0;
      }
    }

    return 0;
  };

  const sumGst = (
    value: {
      cgstAmount: unknown;
      sgstAmount: unknown;
      igstAmount: unknown;
    } | null,
  ) =>
    toSafeNumber(value?.cgstAmount) +
    toSafeNumber(value?.sgstAmount) +
    toSafeNumber(value?.igstAmount);

  const salesByDate = new Map<string, { sales: number; orders: number }>();
  for (const row of chartRows) {
    const key = istDayOf(row.createdAt).toISOString().slice(0, 10);
    const current = salesByDate.get(key) ?? { sales: 0, orders: 0 };
    current.sales +=
      Number(row.total ?? 0) - row.creditNotes.reduce((s, n) => s + Number(n.amount), 0);
    current.orders += 1;
    salesByDate.set(key, current);
  }
  for (const [key, amount] of chartPayouts) {
    const current = salesByDate.get(key) ?? { sales: 0, orders: 0 };
    current.sales += amount;
    salesByDate.set(key, current);
  }

  const chart: Array<{
    date: string;
    label: string;
    sales: number;
    orders: number;
  }> = [];
  for (let day = rangeFrom; day <= rangeTo; day = nextDay(day)) {
    const key = day.toISOString().slice(0, 10);
    const bucket = salesByDate.get(key) ?? { sales: 0, orders: 0 };
    chart.push({
      date: key,
      label: day.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        timeZone: "UTC",
      }),
      sales: Number(bucket.sales ?? 0),
      orders: bucket.orders ?? 0,
    });
  }

  res.json({
    summary: {
      totalOrdersReceived: allTime._count.id ?? 0,
      totalSales:
        Number(allTime._sum.total ?? 0) -
        toSafeNumber(allTimeCredits._sum.amount) +
        allTimePayouts.sales,
      totalGstReceived: sumGst(allTime._sum) - sumGst(allTimeCredits._sum),
      ordersThisMonth: thisMonth._count.id ?? 0,
      monthlySales:
        Number(thisMonth._sum.total ?? 0) - toSafeNumber(monthCredits._sum.amount) + monthPayouts,
      monthlyGstReceived: sumGst(thisMonth._sum) - sumGst(monthCredits._sum),
      rangeOrders: selectedRange._count.id ?? 0,
      rangeSales:
        Number(selectedRange._sum.total ?? 0) -
        toSafeNumber(rangeCredits._sum.amount) +
        rangePayouts,
      rangeGstReceived: sumGst(selectedRange._sum) - sumGst(rangeCredits._sum),
    },
    chart,
  });
});

adminOrderRouter.get("/collections", requirePermission("dashboard.read"), async (req, res) => {
  res.json(await getCollectionsSummary(parseCollectionsQuery(req.query)));
});

adminOrderRouter.get(
  "/collections/pending",
  requirePermission("dashboard.read"),
  async (req, res) => {
    res.json(await getPendingCollections(parsePendingQuery(req.query)));
  },
);

// Server-Sent Events channel — admin subscribes here and gets a `new-order`
// message every time an order is placed (any source).
adminOrderRouter.get("/stream", requirePermission("orders.read"), (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  // Initial hello so the client's onopen fires immediately.
  res.write(`event: ready\ndata: {}\n\n`);

  const onNewOrder = (event: NewOrderEvent) => {
    res.write(`event: new-order\ndata: ${JSON.stringify(event)}\n\n`);
  };
  const onCancelled = (event: OrderCancelledEvent) => {
    res.write(`event: order-cancelled\ndata: ${JSON.stringify(event)}\n\n`);
  };
  orderEvents.on("new-order", onNewOrder);
  orderEvents.on("order-cancelled", onCancelled);

  // Heartbeat every 25s so proxies / load balancers don't cut idle streams.
  const heartbeat = setInterval(() => {
    res.write(`: hb\n\n`);
  }, 25_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    orderEvents.off("new-order", onNewOrder);
    orderEvents.off("order-cancelled", onCancelled);
    res.end();
  });
});

/**
 * GST invoice register for a date range or Indian financial year.
 * Issues missing invoice numbers for paid/partial orders in the window, then
 * returns an XLS workbook (register + lines + HSN) or a summary PDF.
 * Must sit before /:idOrNumber so "gst-export" is not parsed as an id.
 */
adminOrderRouter.get("/gst-export", requirePermission("invoices.read"), async (req, res) => {
  const formatRaw = String(req.query.format ?? "xlsx").toLowerCase();
  if (formatRaw !== "xlsx" && formatRaw !== "pdf") {
    throw HttpError.badRequest('format must be "xlsx" or "pdf"');
  }
  const result = await buildGstExport({
    from: typeof req.query.from === "string" ? req.query.from : undefined,
    to: typeof req.query.to === "string" ? req.query.to : undefined,
    fy: typeof req.query.fy === "string" ? req.query.fy : undefined,
    format: formatRaw,
  });
  res.setHeader("Content-Type", result.contentType);
  res.setHeader("Content-Length", result.buffer.length);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
  res.setHeader("X-Gst-Export-Count", String(result.meta.orderCount));
  res.setHeader("X-Gst-Export-Period", result.meta.label);
  res.end(result.buffer);
});

const backupUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 40 * 1024 * 1024 },
});

/**
 * Full orders backup (Orders + OrderItems). Prefer XLSX for round-trip restore;
 * CSV is a denormalized single sheet that also reimports.
 */
adminOrderRouter.get("/backup", requirePermission("orders.read"), async (req, res) => {
  const formatRaw = String(req.query.format ?? "xlsx").toLowerCase();
  if (formatRaw !== "xlsx" && formatRaw !== "csv") {
    throw HttpError.badRequest('format must be "xlsx" or "csv"');
  }
  const result = await buildOrdersBackup({
    format: formatRaw,
    from: typeof req.query.from === "string" ? req.query.from : undefined,
    to: typeof req.query.to === "string" ? req.query.to : undefined,
  });
  res.setHeader("Content-Type", result.contentType);
  res.setHeader("Content-Length", result.buffer.length);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
  res.setHeader("X-Backup-Order-Count", String(result.meta.orderCount));
  res.setHeader("X-Backup-Item-Count", String(result.meta.itemCount));
  res.setHeader("X-Backup-Period", result.meta.label);
  res.end(result.buffer);
});

adminOrderRouter.post(
  "/backup/import",
  requirePermission("orders.update"),
  backupUpload.single("file"),
  async (req, res) => {
    const file = req.file;
    if (!file?.buffer?.length) {
      throw HttpError.badRequest("Upload an orders backup XLSX or CSV file");
    }
    const result = await importOrdersBackup(file.buffer);
    res.json(result);
  },
);

adminOrderRouter.get(
  "/payers",
  requirePermission("orders.read", "expenses.read", "expenses.write"),
  async (_req, res) => {
    res.json(await listBooksPayers());
  },
);

adminOrderRouter.post(
  "/payers",
  requirePermission("orders.update", "expenses.write"),
  async (req, res) => {
    const parsed = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(req.body);
    if (!parsed.success) throw HttpError.badRequest("Invalid name", parsed.error.flatten());
    res.status(201).json(await createBooksPayer(parsed.data.name));
  },
);

adminOrderRouter.get("/:idOrNumber", requirePermission("orders.read"), async (req, res) => {
  const key = req.params.idOrNumber ?? "";
  if (!key) throw HttpError.badRequest("Missing order id");
  let order = key.startsWith("KEY-") ? await getOrderByNumber(key) : await getOrderById(key);
  const inFlight = await prisma.gatewayRefund.count({
    where: { orderId: order.id, status: { in: ["PENDING", "ONHOLD"] } },
  });
  if (inFlight > 0) {
    await syncPendingRefunds(order.id);
    order = await getOrderById(order.id);
  }
  const gatewayRefunds = await prisma.gatewayRefund.findMany({
    where: { orderId: order.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      amount: true,
      status: true,
      refundId: true,
      creditNoteId: true,
      note: true,
      createdByName: true,
      createdAt: true,
    },
  });
  const paymentAttempts = await prisma.paymentAttempt.findMany({
    where: { orderId: order.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      gatewayOrderId: true,
      amount: true,
      status: true,
      gatewayPaymentId: true,
      paymentGroup: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  res.json({
    ...order,
    paymentAttempts,
    gatewayRefunds,
    money: {
      ...orderMoney(order, order.creditNotes),
      ...creditLimits(order, order.creditNotes),
      onlineRefundable: order.paymentMethod === "cashfree" ? await onlineRefundable(order.id) : 0,
    },
  });
});

// Credit notes lower the sale and its GST after the invoice is issued. The
// invoice itself is never touched.
adminOrderRouter.post("/:id/credit-notes", requirePermission("orders.adjust"), async (req, res) => {
  const id = req.params.id ?? "";
  if (!id) throw HttpError.badRequest("Missing order id");
  const parsed = issueCreditNoteSchema.safeParse(req.body);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid credit note";
    throw HttpError.badRequest(message, parsed.error.flatten());
  }
  const staff = (req as AuthenticatedRequest).staff;
  res.status(201).json(await issueCreditNote(id, parsed.data, staff));
});

adminOrderRouter.post(
  "/:id/credit-notes/:cnId/void",
  requirePermission("orders.adjust"),
  async (req, res) => {
    const id = req.params.id ?? "";
    const cnId = req.params.cnId ?? "";
    if (!id || !cnId) throw HttpError.badRequest("Missing id");
    const parsed = voidCreditNoteSchema.safeParse(req.body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? "Invalid reason";
      throw HttpError.badRequest(message, parsed.error.flatten());
    }
    res.json(await voidCreditNote(id, cnId, parsed.data.reason));
  },
);

adminOrderRouter.get(
  "/:id/credit-notes/:cnId/pdf",
  requirePermission("invoices.read"),
  async (req, res) => {
    const id = req.params.id ?? "";
    const cnId = req.params.cnId ?? "";
    if (!id || !cnId) throw HttpError.badRequest("Missing id");
    const { pdf, filename } = await buildCreditNotePdf(id, cnId);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Length", pdf.length);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.end(pdf);
  },
);

adminOrderRouter.patch("/:id/items", requirePermission("orders.update"), async (req, res) => {
  const id = req.params.id ?? "";
  if (!id) throw HttpError.badRequest("Missing order id");
  const parsed = editOrderItemsSchema.safeParse(req.body);
  if (!parsed.success) {
    throw HttpError.badRequest("Invalid item update", parsed.error.flatten());
  }
  const result = await editOrderItems(id, parsed.data);
  notifyOrderUpdated(result.order, {
    previousTotal: result.previousTotal,
    refundDue: result.refundDue,
    refundedOnline: result.refundedOnline,
  });
  res.json(result);
});

adminOrderRouter.patch("/:id/items/order", requirePermission("orders.update"), async (req, res) => {
  const id = req.params.id ?? "";
  if (!id) throw HttpError.badRequest("Missing order id");
  const parsed = reorderOrderItemsSchema.safeParse(req.body);
  if (!parsed.success) {
    throw HttpError.badRequest("Invalid item order", parsed.error.flatten());
  }
  const order = await reorderOrderItems(id, parsed.data.itemIds);
  res.json({ order });
});

adminOrderRouter.patch("/:id/buyer-gst", requirePermission("orders.update"), async (req, res) => {
  const id = req.params.id ?? "";
  if (!id) throw HttpError.badRequest("Missing order id");
  const parsed = updateBuyerGstSchema.safeParse(req.body);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid GST details";
    throw HttpError.badRequest(message, parsed.error.flatten());
  }
  res.json(await updateBuyerGst(id, parsed.data));
});

adminOrderRouter.delete("/:id", requirePermission("orders.delete"), async (req, res) => {
  const id = req.params.id ?? "";
  if (!id) throw HttpError.badRequest("Missing order id");
  const parsed = deleteOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    throw HttpError.badRequest("Type the order number to confirm");
  }
  const staff = (req as AuthenticatedRequest).staff;
  res.json(
    await deleteOrder(
      id,
      parsed.data.confirmOrderNumber,
      staff && { id: staff.id, name: staff.name },
    ),
  );
});

// Both invoice routes assign a permanent number on first use, which is why
// they sit behind invoices.read rather than orders.read.
adminOrderRouter.get("/:id/invoice", requirePermission("invoices.read"), async (req, res) => {
  const id = req.params.id ?? "";
  if (!id) throw HttpError.badRequest("Missing order id");
  const { data, pdf, filename } = await buildInvoicePdf(id);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Length", pdf.length);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  // Lets the admin UI show the issued number without parsing the PDF.
  res.setHeader("X-Invoice-Number", data.invoiceNumber);
  res.end(pdf);
});

adminOrderRouter.post(
  "/:id/invoice/email",
  requirePermission("invoices.read"),
  async (req, res) => {
    const id = req.params.id ?? "";
    if (!id) throw HttpError.badRequest("Missing order id");
    const result = await sendInvoiceEmail(id);
    res.json(result);
  },
);

// Delivery challan. Separate permission from invoices: this is the goods
// handover note, not a tax document, and it draws from its own number series.
// Deliberately not gated on payment — the challan travels with the goods
// whether or not the money has arrived.
adminOrderRouter.get("/:id/challan", requirePermission("challans.read"), async (req, res) => {
  const id = req.params.id ?? "";
  if (!id) throw HttpError.badRequest("Missing order id");
  const { data, pdf, filename } = await buildChallanPdf(id);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Length", pdf.length);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  // Lets the admin UI show the issued number without parsing the PDF.
  res.setHeader("X-Challan-Number", data.challanNumber);
  res.end(pdf);
});

const addressUpdateSchema = z
  .object({
    line1: z.string().trim().min(1),
    line2: z.string().trim().nullable().optional(),
    landmark: z.string().trim().nullable().optional(),
    mapSearchQuery: z.string().trim().nullable().optional(),
    pincode: z.string().trim().min(3).max(12),
    city: z.string().trim().nullable().optional(),
    area: z.string().trim().nullable().optional(),
    state: z.string().trim().nullable().optional(),
    stateCode: z.string().trim().nullable().optional(),
  })
  .nullable();

const updateSchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  customerName: z.string().trim().min(1).max(120).optional(),
  customerPhone: z.string().trim().min(7).max(20).optional(),
  customerEmail: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().email().nullable().optional(),
  ),
  customerCompanyName: z.string().trim().max(160).nullable().optional(),
  recipientName: z.string().trim().max(120).nullable().optional(),
  deliveryPhone: z.string().trim().max(20).nullable().optional(),
  deliveryAddress: addressUpdateSchema.optional(),
  billingAddress: addressUpdateSchema.optional(),
  paymentStatus: z
    .enum(["PENDING", "PARTIAL", "PAID", "FAILED", "REFUNDED"])
    .optional() satisfies z.ZodType<PaymentStatus | undefined>,
  paymentMode: z.enum(["FULL", "ADVANCE"]).optional() satisfies z.ZodType<PaymentMode | undefined>,
  advanceAmount: z.coerce.number().nonnegative().optional(),
  paymentMethod: z.enum(OFFLINE_PAYMENT_METHODS).optional(),
  paymentScreenshotUrls: z.array(z.string().url()).max(MAX_PAYMENT_SCREENSHOTS).optional(),
  payments: z.array(orderPaymentInputSchema).max(MAX_ORDER_PAYMENTS).optional(),
  addPayment: orderPaymentInputSchema.optional(),
  removePaymentId: z.string().min(1).optional(),
  adminNotes: z.string().trim().max(2000).nullable().optional(),
  deliveryCost: z.coerce.number().nonnegative().nullable().optional(),
  deliveryPaidById: z.string().trim().min(1).nullable().optional(),
  discountReason: z
    .enum(["COUPON", "DELIVERY", "INFLUENCER", "GOODWILL", "STAFF", "OTHER"])
    .nullable()
    .optional(),
  discountNote: z.string().trim().max(400).nullable().optional(),
  items: z
    .array(
      z.object({
        id: z.string().min(1),
        deliveryDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
        deliverySlotKey: z.string().trim().min(1).nullable(),
        deliverySlotLabel: z.string().trim().min(1).nullable(),
      }),
    )
    .min(1)
    .optional(),
});

adminOrderRouter.patch("/:id", requirePermission("orders.update"), async (req, res) => {
  const id = req.params.id ?? "";
  if (!id) throw HttpError.badRequest("Missing order id");
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    throw HttpError.badRequest("Invalid update", parsed.error.flatten());
  }
  if (parsed.data.discountReason === "OTHER" && !parsed.data.discountNote) {
    throw HttpError.badRequest("Add a note when the discount reason is other");
  }
  const {
    advanceAmount,
    paymentStatus,
    status,
    items,
    payments,
    addPayment,
    removePaymentId,
    paymentScreenshotUrls,
    ...rest
  } = parsed.data;
  const data: {
    status?: OrderStatus;
    paymentStatus?: PaymentStatus;
    paymentMode?: PaymentMode;
    advanceAmount?: number;
    paymentMethod?: (typeof OFFLINE_PAYMENT_METHODS)[number];
    paymentScreenshotUrls?: string[];
    adminNotes?: string | null;
    customerName?: string;
    customerPhone?: string;
    customerEmail?: string | null;
    customerCompanyName?: string | null;
    recipientName?: string | null;
    deliveryPhone?: string | null;
    deliveryAddress?: Prisma.InputJsonValue | null;
    billingAddress?: Prisma.InputJsonValue | null;
    deliveryCost?: number | null;
    deliveryPaidById?: string | null;
    discountReason?: "COUPON" | "DELIVERY" | "INFLUENCER" | "GOODWILL" | "STAFF" | "OTHER" | null;
    discountNote?: string | null;
  } = { ...rest };
  if (data.deliveryPaidById !== undefined) {
    data.deliveryPaidById = data.deliveryPaidById
      ? await resolvePayer(data.deliveryPaidById)
      : null;
  }

  let previousStatus: OrderStatus | undefined;
  if (status === "CANCELLED") {
    const staff = (req as AuthenticatedRequest).staff;
    if (!staff || !staffHasPermission(staff, "orders.cancel")) {
      throw HttpError.forbidden("You don't have permission to cancel orders");
    }
    await cancelOrderAsAdmin(id);
  } else if (status !== undefined) {
    const existing = await prisma.order.findUnique({ where: { id }, select: { status: true } });
    if (!existing) throw HttpError.notFound("Order not found");
    previousStatus = existing.status;
    data.status = status;
  }

  if (rest.paymentMethod !== undefined) {
    const existing = await prisma.order.findUnique({
      where: { id },
      select: { paymentMethod: true },
    });
    if (!existing) throw HttpError.notFound("Order not found");
    if (existing.paymentMethod === "cashfree") {
      throw HttpError.badRequest("Online (Cashfree) payments can't be changed to another mode");
    }
  }

  const lineOp =
    payments !== undefined || addPayment !== undefined || removePaymentId !== undefined;
  if (
    lineOp ||
    advanceAmount !== undefined ||
    paymentStatus !== undefined ||
    paymentScreenshotUrls !== undefined
  ) {
    const existing = await prisma.order.findUnique({
      where: { id },
      select: { total: true, paymentMethod: true },
    });
    if (!existing) throw HttpError.notFound("Order not found");
    const total = Number(existing.total);
    const isCashfree = existing.paymentMethod === "cashfree";
    if (isCashfree && lineOp) {
      throw HttpError.badRequest("Payment lines are for offline collections");
    }

    if (!isCashfree && lineOp) {
      if (addPayment?.receivedById) {
        addPayment.receivedById = await resolvePayer(addPayment.receivedById);
      }
      if (payments) {
        for (const line of payments) {
          if (line.receivedById) line.receivedById = await resolvePayer(line.receivedById);
        }
      }
      await prisma.$transaction(async (tx) => {
        if (payments !== undefined) await replaceOrderPayments(tx, id, payments, total);
        else if (addPayment) await addOrderPayment(tx, id, addPayment, total);
        else if (removePaymentId) await removeOrderPayment(tx, id, removePaymentId, total);
      });
      delete data.paymentMethod;
      delete data.paymentMode;
    } else if (!isCashfree && (advanceAmount !== undefined || paymentStatus === "PAID")) {
      const target =
        paymentStatus === "PAID" && advanceAmount === undefined
          ? total
          : Math.min(Math.max(advanceAmount ?? 0, 0), total);
      await prisma.$transaction((tx) => adjustCashLineForAdvance(tx, id, target, total));
      delete data.paymentMethod;
      delete data.paymentMode;
      if (paymentStatus && paymentStatus !== "PAID") {
        data.paymentStatus = paymentStatus;
      }
    } else {
      if (advanceAmount !== undefined) {
        const clamped = Math.min(Math.max(advanceAmount, 0), total);
        data.advanceAmount = clamped;
        data.paymentStatus =
          paymentStatus ?? (clamped <= 0 ? "PENDING" : clamped >= total ? "PAID" : "PARTIAL");
      } else if (paymentStatus !== undefined) {
        data.paymentStatus = paymentStatus;
        if (paymentStatus === "PAID") data.advanceAmount = total;
      }
    }

    if (paymentScreenshotUrls !== undefined && !lineOp) {
      data.paymentScreenshotUrls = paymentScreenshotUrls;
    }
  }

  if (items) {
    const existing = await prisma.order.findUnique({
      where: { id },
      select: {
        status: true,
        items: { select: { id: true } },
      },
    });
    if (!existing) throw HttpError.notFound("Order not found");
    if (existing.status === "CANCELLED" || existing.status === "DELIVERED") {
      throw HttpError.badRequest("Can't change delivery date on a delivered or cancelled order.");
    }
    const knownIds = new Set(existing.items.map((i) => i.id));
    for (const item of items) {
      if (!knownIds.has(item.id)) {
        throw HttpError.badRequest("Item does not belong to this order");
      }
      if (item.deliveryDate) {
        if (!item.deliverySlotKey || !item.deliverySlotLabel) {
          throw HttpError.badRequest("Pick a time slot when setting a delivery date.");
        }
        await assertKitchenOpenOn(item.deliveryDate);
      }
    }
    await prisma.$transaction(
      items.map((item) =>
        prisma.orderItem.update({
          where: { id: item.id },
          data: {
            deliveryDate: item.deliveryDate ? new Date(`${item.deliveryDate}T00:00:00.000Z`) : null,
            deliverySlotKey: item.deliveryDate ? item.deliverySlotKey : null,
            deliverySlotLabel: item.deliveryDate ? item.deliverySlotLabel : null,
          },
        }),
      ),
    );
  }

  const orderFields = Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined),
  );
  if (Object.keys(orderFields).length > 0) {
    await prisma.order.update({
      where: { id },
      data: orderFields,
    });
  }
  if (parsed.data.deliveryCost !== undefined || parsed.data.deliveryPaidById !== undefined) {
    const forBooks = await prisma.order.findUnique({
      where: { id },
      select: {
        orderNumber: true,
        createdAt: true,
        deliveryCost: true,
        deliveryPaidById: true,
        items: { select: { deliveryDate: true } },
      },
    });
    if (forBooks) {
      const dated = forBooks.items
        .map((i) => i.deliveryDate)
        .filter((d): d is Date => Boolean(d))
        .sort((a, b) => a.getTime() - b.getTime())[0];
      const staff = req as AuthenticatedRequest;
      const createdByUserId = staff.staff?.id ?? staff.user?.id;
      if (createdByUserId) {
        const cost =
          parsed.data.deliveryCost !== undefined
            ? parsed.data.deliveryCost
            : forBooks.deliveryCost != null
              ? Number(forBooks.deliveryCost)
              : null;
        await syncOrderDeliveryExpense({
          orderId: id,
          orderNumber: forBooks.orderNumber,
          deliveryCost: cost,
          shopDate: dated ?? istDayOf(forBooks.createdAt),
          createdByUserId,
          paidById:
            parsed.data.deliveryPaidById !== undefined
              ? (data.deliveryPaidById ?? null)
              : forBooks.deliveryPaidById,
        });
      }
    }
  }
  let updated = await getOrderById(id);

  // Delivery is the supply, so the invoice number is issued then, dated by the
  // delivery date even when staff mark it a few days late.
  if (status === "DELIVERED" && !updated.invoiceNumber) {
    try {
      await ensureInvoiceNumber(id);
      updated = await getOrderById(id);
    } catch (err) {
      logger.error({ err, orderId: id }, "invoice number on delivery failed");
    }
  }

  if (
    previousStatus &&
    status &&
    status !== previousStatus &&
    (status === "OUT_FOR_DELIVERY" || status === "DELIVERED")
  ) {
    void sendOrderStatusWhatsApp(updated, status).catch((err) => {
      logger.error({ err, orderId: id, status }, "order status whatsapp failed");
    });
  }

  res.json(updated);
});
