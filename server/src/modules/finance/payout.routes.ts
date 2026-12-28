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
  canonicalPlatform,
  getPayout,
  getPlatformPayoutTotals,
  listOutlets,
  requireActiveOutlet,
  resolvePayoutFigures,
  serializeOutlet,
  serializePayout,
  snapshotFromOutlet,
  voidPayout,
} from "./payout.service.js";

export const adminPayoutRouter = Router();

const outletBodySchema = z.object({
  platform: z.string().trim().min(1).max(40),
  companyName: z.string().trim().min(1).max(120),
  restaurantId: z.string().trim().min(1).max(80),
  label: z
    .string()
    .trim()
    .max(80)
    .optional()
    .nullable()
    .transform((v) => v || null),
});

const optionalMoney = z.union([z.number(), z.string(), z.null(), z.undefined()]).transform((v) => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim().replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return money(n);
});

const optionalOrderCount = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v == null || v === "") return null;
    const n = typeof v === "number" ? v : Number(String(v).trim().replace(/,/g, ""));
    if (!Number.isFinite(n)) return null;
    return Math.trunc(n);
  })
  .pipe(z.number().int().min(0).max(1_000_000).nullable());

const payoutBodySchema = z
  .object({
    outletId: z.string().trim().min(1),
    payoutDate: z.string().trim(),
    amount: z.coerce.number().positive(),
    periodFrom: z.string().trim().min(1, "Add the week start date"),
    periodTo: z.string().trim().min(1, "Add the week end date"),
    orderCount: optionalOrderCount,
    grossOrderValue: optionalMoney,
    discountsPromotions: optionalMoney,
    serviceFee: optionalMoney,
    investmentGrowth: optionalMoney,
    taxDeductions: optionalMoney,
    refundsAdditions: optionalMoney,
    penaltiesOther: optionalMoney,
    notes: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .nullable()
      .transform((v) => v || null),
  })
  .superRefine((data, ctx) => {
    if (data.periodFrom > data.periodTo) {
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

function statementData(parsed: z.infer<typeof payoutBodySchema>): {
  amount: number;
  orderCount: number | null;
  grossOrderValue: number | null;
  discountsPromotions: number | null;
  netOrderValue: number | null;
  serviceFee: number | null;
  investmentGrowth: number | null;
  taxDeductions: number | null;
  refundsAdditions: number | null;
  penaltiesOther: number | null;
} {
  const figures = resolvePayoutFigures(
    {
      orderCount: parsed.orderCount,
      grossOrderValue: parsed.grossOrderValue,
      discountsPromotions: parsed.discountsPromotions,
      serviceFee: parsed.serviceFee,
      investmentGrowth: parsed.investmentGrowth,
      taxDeductions: parsed.taxDeductions,
      refundsAdditions: parsed.refundsAdditions,
      penaltiesOther: parsed.penaltiesOther,
    },
    parsed.amount,
  );
  return {
    amount: figures.amount,
    orderCount: figures.orderCount,
    grossOrderValue: figures.lines?.grossOrderValue ?? null,
    discountsPromotions: figures.lines?.discountsPromotions ?? null,
    netOrderValue: figures.netOrderValue,
    serviceFee: figures.lines?.serviceFee ?? null,
    investmentGrowth: figures.lines?.investmentGrowth ?? null,
    taxDeductions: figures.lines?.taxDeductions ?? null,
    refundsAdditions: figures.lines?.refundsAdditions ?? null,
    penaltiesOther: figures.lines?.penaltiesOther ?? null,
  };
}

adminPayoutRouter.get("/outlets", async (req, res) => {
  res.json(await listOutlets(req.query.includeArchived === "1"));
});

adminPayoutRouter.post("/outlets", async (req, res) => {
  requireBooksWrite(req as AuthenticatedRequest);
  const parsed = outletBodySchema.safeParse(req.body);
  if (!parsed.success) throw HttpError.badRequest("Invalid restaurant", parsed.error.flatten());
  const platform = canonicalPlatform(parsed.data.platform);
  const restaurantId = parsed.data.restaurantId;
  const existing = await prisma.payoutOutlet.findUnique({
    where: { platform_restaurantId: { platform, restaurantId } },
  });
  if (existing && !existing.archivedAt) {
    throw HttpError.conflict("That restaurant ID is already saved for this platform");
  }
  if (existing?.archivedAt) {
    const restored = await prisma.payoutOutlet.update({
      where: { id: existing.id },
      data: {
        companyName: parsed.data.companyName,
        label: parsed.data.label,
        archivedAt: null,
      },
    });
    res.status(201).json(serializeOutlet(restored));
    return;
  }
  const created = await prisma.payoutOutlet.create({
    data: {
      platform,
      companyName: parsed.data.companyName,
      restaurantId,
      label: parsed.data.label,
    },
  });
  res.status(201).json(serializeOutlet(created));
});

adminPayoutRouter.patch("/outlets/:id", async (req, res) => {
  requireBooksWrite(req as AuthenticatedRequest);
  const id = req.params.id ?? "";
  const existing = await prisma.payoutOutlet.findUnique({ where: { id } });
  if (!existing) throw HttpError.notFound("Restaurant not found");
  const parsed = outletBodySchema.safeParse(req.body);
  if (!parsed.success) throw HttpError.badRequest("Invalid restaurant", parsed.error.flatten());
  const platform = canonicalPlatform(parsed.data.platform);
  const restaurantId = parsed.data.restaurantId;
  const clash = await prisma.payoutOutlet.findUnique({
    where: { platform_restaurantId: { platform, restaurantId } },
  });
  if (clash && clash.id !== id) {
    throw HttpError.conflict("That restaurant ID is already saved for this platform");
  }
  const updated = await prisma.payoutOutlet.update({
    where: { id },
    data: {
      platform,
      companyName: parsed.data.companyName,
      restaurantId,
      label: parsed.data.label,
    },
  });
  res.json(serializeOutlet(updated));
});

adminPayoutRouter.post("/outlets/:id/archive", async (req, res) => {
  requireBooksWrite(req as AuthenticatedRequest);
  const id = req.params.id ?? "";
  const existing = await prisma.payoutOutlet.findUnique({ where: { id } });
  if (!existing) throw HttpError.notFound("Restaurant not found");
  if (existing.archivedAt) throw HttpError.badRequest("Already archived");
  const row = await prisma.payoutOutlet.update({
    where: { id },
    data: { archivedAt: new Date() },
  });
  res.json(serializeOutlet(row));
});

adminPayoutRouter.get("/companies", async (_req, res) => {
  const rows = await prisma.payoutOutlet.findMany({
    where: { archivedAt: null },
    select: { companyName: true },
    orderBy: { companyName: "asc" },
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
  const platformRaw = typeof req.query.platform === "string" ? req.query.platform.trim() : "";
  const platform = platformRaw ? canonicalPlatform(platformRaw) : undefined;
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
            { platform: { contains: search, mode: "insensitive" } },
            { notes: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [rows, total, sum, platformRows] = await Promise.all([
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
    prisma.platformPayout.findMany({
      where: { voidedAt: null },
      distinct: ["platform"],
      select: { platform: true },
      orderBy: { platform: "asc" },
    }),
  ]);

  res.json({
    ...pageJson(rows.map(serializePayout), total, page, pageSize),
    sum: money(sum._sum.amount ?? 0),
    platforms: platformRows.map((r) => r.platform),
  });
});

adminPayoutRouter.get("/:id", async (req, res) => {
  res.json(await getPayout(req.params.id ?? ""));
});

adminPayoutRouter.post("/", async (req, res) => {
  const staff = requireBooksWrite(req as AuthenticatedRequest);
  const parsed = payoutBodySchema.safeParse(req.body);
  if (!parsed.success) throw HttpError.badRequest("Invalid payout", parsed.error.flatten());
  const outlet = await requireActiveOutlet(parsed.data.outletId);
  const { periodFrom, periodTo } = periodDates(parsed.data.periodFrom, parsed.data.periodTo);
  const created = await prisma.platformPayout.create({
    data: {
      ...snapshotFromOutlet(outlet),
      ...statementData(parsed.data),
      payoutDate: parseDateKey(parsed.data.payoutDate),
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
  const outlet = await requireActiveOutlet(parsed.data.outletId);
  const { periodFrom, periodTo } = periodDates(parsed.data.periodFrom, parsed.data.periodTo);
  const updated = await prisma.platformPayout.update({
    where: { id },
    data: {
      ...snapshotFromOutlet(outlet),
      ...statementData(parsed.data),
      payoutDate: parseDateKey(parsed.data.payoutDate),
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
