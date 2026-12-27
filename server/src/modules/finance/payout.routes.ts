import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/db.js";
import { HttpError } from "../../utils/httpError.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { calendarRange } from "../../lib/calendarDay.js";
import {
  money,
  optionalDateKey,
  pageJson,
  pageParams,
  parseDateKey,
  requireBooksWrite,
} from "./books.shared.js";
import {
  getPayout,
  getPlatformPayoutTotals,
  PAYOUT_PLATFORMS,
  serializePayout,
  voidPayout,
} from "./payout.service.js";

export const adminPayoutRouter = Router();

const platformEnum = z.enum(PAYOUT_PLATFORMS);

const payoutBodySchema = z
  .object({
    platform: platformEnum,
    payoutDate: z.string().trim(),
    amount: z.coerce.number().positive(),
    companyName: z.string().trim().min(1).max(120),
    restaurantId: z.string().trim().min(1).max(80),
    periodFrom: z.string().trim().optional().nullable(),
    periodTo: z.string().trim().optional().nullable(),
    notes: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .nullable()
      .transform((v) => v || null),
  })
  .superRefine((data, ctx) => {
    const from = data.periodFrom?.trim() || "";
    const to = data.periodTo?.trim() || "";
    if (from && !to) {
      ctx.addIssue({
        code: "custom",
        path: ["periodTo"],
        message: "Add the week end date",
      });
    }
    if (to && !from) {
      ctx.addIssue({
        code: "custom",
        path: ["periodFrom"],
        message: "Add the week start date",
      });
    }
    if (from && to && from > to) {
      ctx.addIssue({
        code: "custom",
        path: ["periodTo"],
        message: "Week end must be on or after the start",
      });
    }
  });

function periodDates(from?: string | null, to?: string | null) {
  const start = from?.trim() ? parseDateKey(from) : null;
  const end = to?.trim() ? parseDateKey(to) : null;
  return { periodFrom: start, periodTo: end };
}

adminPayoutRouter.get("/companies", async (_req, res) => {
  const rows = await prisma.platformPayout.findMany({
    where: { voidedAt: null },
    select: { companyName: true },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  const seen = new Set<string>();
  const items: string[] = [];
  for (const row of rows) {
    const name = row.companyName.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(name);
  }
  items.sort((a, b) => a.localeCompare(b));
  res.json({ items });
});

adminPayoutRouter.get("/summary", async (req, res) => {
  const parsed = calendarRange.safeParse(req.query);
  if (!parsed.success) throw HttpError.badRequest("Invalid date range", parsed.error.flatten());
  res.json(await getPlatformPayoutTotals(parsed.data));
});

adminPayoutRouter.get("/", async (req, res) => {
  const { page, pageSize, skip } = pageParams(req.query);
  const from = optionalDateKey(req.query.from);
  const to = optionalDateKey(req.query.to);
  const platformRaw = typeof req.query.platform === "string" ? req.query.platform : "";
  const platform = PAYOUT_PLATFORMS.includes(platformRaw as (typeof PAYOUT_PLATFORMS)[number])
    ? (platformRaw as (typeof PAYOUT_PLATFORMS)[number])
    : undefined;
  const company = typeof req.query.company === "string" ? req.query.company.trim() : "";
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";

  const where: Prisma.PlatformPayoutWhereInput = {
    voidedAt: req.query.includeVoided === "1" ? undefined : null,
    ...(from || to
      ? {
          payoutDate: {
            ...(from ? { gte: from } : {}),
            ...(to
              ? {
                  lt: (() => {
                    const d = new Date(to);
                    d.setUTCDate(d.getUTCDate() + 1);
                    return d;
                  })(),
                }
              : {}),
          },
        }
      : {}),
    ...(platform ? { platform } : {}),
    ...(company ? { companyName: { equals: company, mode: "insensitive" } } : {}),
    ...(search
      ? {
          OR: [
            { companyName: { contains: search, mode: "insensitive" } },
            { restaurantId: { contains: search, mode: "insensitive" } },
            { notes: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [rows, total, sum] = await Promise.all([
    prisma.platformPayout.findMany({
      where,
      orderBy: [{ payoutDate: "desc" }, { createdAt: "desc" }],
      skip,
      take: pageSize,
    }),
    prisma.platformPayout.count({ where }),
    prisma.platformPayout.aggregate({
      where: { ...where, voidedAt: null },
      _sum: { amount: true },
    }),
  ]);

  res.json({
    ...pageJson(rows.map(serializePayout), total, page, pageSize),
    sum: money(sum._sum.amount ?? 0),
  });
});

adminPayoutRouter.get("/:id", async (req, res) => {
  res.json(await getPayout(req.params.id ?? ""));
});

adminPayoutRouter.post("/", async (req, res) => {
  const staff = requireBooksWrite(req as AuthenticatedRequest);
  const parsed = payoutBodySchema.safeParse(req.body);
  if (!parsed.success) throw HttpError.badRequest("Invalid payout", parsed.error.flatten());
  const { periodFrom, periodTo } = periodDates(parsed.data.periodFrom, parsed.data.periodTo);
  const created = await prisma.platformPayout.create({
    data: {
      platform: parsed.data.platform,
      payoutDate: parseDateKey(parsed.data.payoutDate),
      amount: parsed.data.amount,
      companyName: parsed.data.companyName,
      restaurantId: parsed.data.restaurantId,
      periodFrom,
      periodTo,
      notes: parsed.data.notes,
      createdByUserId: staff.id,
    },
  });
  res.status(201).json(serializePayout(created));
});

adminPayoutRouter.patch("/:id", async (req, res) => {
  requireBooksWrite(req as AuthenticatedRequest);
  const id = req.params.id ?? "";
  const existing = await prisma.platformPayout.findUnique({ where: { id } });
  if (!existing) throw HttpError.notFound("Payout not found");
  if (existing.voidedAt) throw HttpError.badRequest("Voided payouts cannot be edited");
  const parsed = payoutBodySchema.safeParse(req.body);
  if (!parsed.success) throw HttpError.badRequest("Invalid payout", parsed.error.flatten());
  const { periodFrom, periodTo } = periodDates(parsed.data.periodFrom, parsed.data.periodTo);
  const updated = await prisma.platformPayout.update({
    where: { id },
    data: {
      platform: parsed.data.platform,
      payoutDate: parseDateKey(parsed.data.payoutDate),
      amount: parsed.data.amount,
      companyName: parsed.data.companyName,
      restaurantId: parsed.data.restaurantId,
      periodFrom,
      periodTo,
      notes: parsed.data.notes,
    },
  });
  res.json(serializePayout(updated));
});

adminPayoutRouter.post("/:id/void", async (req, res) => {
  requireBooksWrite(req as AuthenticatedRequest);
  res.json(await voidPayout(req.params.id ?? ""));
});
