import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/db.js";
import { HttpError } from "../../utils/httpError.js";
import { flattenFlavorGroup, flavorGroupSelect } from "../flavors/flavor.group.js";

const optionSchema = z.object({
  key: z.string().trim().min(1),
  label: z.string().trim().min(1),
  price: z.coerce.number().default(0),
  weightGrams: z.coerce.number().int().positive().nullable().optional(),
  diameterMm: z.coerce.number().int().positive().nullable().optional(),
  imageUrl: z.string().url().nullable().optional(),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().default(0),
});

/** Omitted = leave as is; null or "" = no discount. */
const discountedPriceField = z
  .preprocess((v) => (v === "" ? null : v), z.coerce.number().positive().nullable())
  .optional();

export const createProductSchema = z.object({
  name: z.string().trim().min(2, "Name is required"),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, "Lowercase letters, digits, hyphens only"),
  shortDescription: z.string().trim().max(300).optional().nullable(),
  description: z.string().trim().optional().nullable(),

  categoryIds: z.array(z.string().min(1)).min(1, "Pick at least one category"),

  images: z.array(z.string().url()).max(10),

  basePrice: z.coerce.number().nonnegative(),
  discountedPrice: discountedPriceField,
  productType: z.enum(["FIXED_VARIANTS", "CONFIGURABLE"]).default("CONFIGURABLE"),
  template: z.enum(["CAKE", "PIZZA", "OTHER"]).default("CAKE"),
  isCustomizable: z.boolean().default(false),
  isEggless: z.boolean().default(true),
  isSpicy: z.boolean().default(false),
  sellByPound: z.boolean().default(false),
  minGrams: z.coerce.number().int().positive().nullable().optional(),
  maxGrams: z.coerce.number().int().positive().nullable().optional(),
  allowCustomSize: z.boolean().default(false),

  supportsMessageOnCake: z.boolean().default(false),
  messageMaxLength: z.coerce.number().int().positive().default(40),
  supportsSameDayDelivery: z.boolean().default(false),
  leadTimeHours: z.coerce.number().int().nonnegative().default(0),
  canBeDeliveredPanIndia: z.boolean().default(false),
  isHealthyTreat: z.boolean().default(false),

  gstRate: z.coerce.number().min(0).max(28).default(5),
  hsnCode: z.string().trim().default("1905"),
  priceIsGstInclusive: z.boolean().default(true),

  allergens: z.array(z.string().trim()).default([]),
  metaTitle: z.string().trim().max(70).optional().nullable(),
  metaDescription: z.string().trim().max(160).optional().nullable(),
  adminNotes: z.string().trim().optional().nullable(),
  kitchenNotes: z.string().trim().optional().nullable(),

  isActive: z.boolean().default(true),
  isAvailable: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
  sortOrder: z.coerce.number().int().default(0),

  flavorIds: z.array(z.string()).default([]),
  tagIds: z.array(z.string()).default([]),

  // Pizza-specific inputs. Optional so cake payloads don't have to send them.
  sizeOptions: z.array(optionSchema).optional(),
  crustOptions: z.array(optionSchema).optional(),
  toppingIds: z.array(z.string()).optional(),
  addonIds: z.array(z.string()).optional(),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;

/** Cakes always take a message and are never spicy. */
function cakeCustomization(
  template: "CAKE" | "PIZZA" | "OTHER",
  isSpicy: boolean,
  supportsMessageOnCake: boolean,
) {
  if (template === "CAKE") {
    return { isSpicy: false, supportsMessageOnCake: true };
  }
  return { isSpicy, supportsMessageOnCake: false };
}

/** Storefront lists active catalogue products (including out-of-stock). */
const PUBLIC_LIST_WHERE = {
  isActive: true,
} as const;

const ADMIN_LIST_SELECT = {
  id: true,
  slug: true,
  name: true,
  basePrice: true,
  discountedPrice: true,
  gstRate: true,
  priceIsGstInclusive: true,
  productType: true,
  template: true,
  isActive: true,
  isAvailable: true,
  isFeatured: true,
  archivedAt: true,
  images: true,
  createdAt: true,
  categoryLinks: {
    select: { category: { select: { id: true, name: true, slug: true } } },
  },
  // Size group drives variant pricing (e.g. pizzas priced per-size with
  // basePrice = 0). Admin list needs the resulting price range, not the
  // raw basePrice, which can be misleadingly 0.
  optionGroups: {
    where: { key: "size" },
    select: {
      priceMode: true,
      options: {
        where: { isActive: true },
        select: { price: true },
      },
    },
  },
} as const;

function decorateAdminListRow<
  T extends {
    basePrice: unknown;
    discountedPrice: unknown;
    categoryLinks: { category: { id: string; name: string; slug: string } }[];
    optionGroups: {
      priceMode: "ABSOLUTE" | "DELTA";
      options: { price: unknown }[];
    }[];
  },
>(row: T) {
  const { optionGroups, categoryLinks, discountedPrice: rawDiscounted, ...rest } = row;
  const base = Number(rest.basePrice);
  const sizeGroup = optionGroups[0];
  const categories = categoryLinks.map((l) => l.category);
  const discountedPrice = rawDiscounted != null ? Number(rawDiscounted) : null;
  const factor = priceFactor(actualStartingPrice(rest.basePrice, sizeGroup), discountedPrice);
  const pricing = { discountedPrice, priceFactor: factor };
  if (!sizeGroup || sizeGroup.options.length === 0) {
    return { ...rest, categories, priceMin: base, priceMax: base, ...pricing };
  }
  const prices = sizeGroup.options.map((o) => Number(o.price));
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const priceMin = sizeGroup.priceMode === "ABSOLUTE" ? min : base + min;
  const priceMax = sizeGroup.priceMode === "ABSOLUTE" ? max : base + max;
  return { ...rest, categories, priceMin, priceMax, ...pricing };
}

function buildAdminProductSearchWhere(search?: string) {
  const q = search?.trim();
  if (!q) return {};
  return {
    OR: [
      { name: { contains: q, mode: "insensitive" as const } },
      { slug: { contains: q, mode: "insensitive" as const } },
      {
        categoryLinks: {
          some: {
            category: { name: { contains: q, mode: "insensitive" as const } },
          },
        },
      },
    ],
  };
}

export type AdminProductListScope = "catalog" | "archived" | "all";

export async function listProducts(
  page = 1,
  pageSize = 20,
  search?: string,
  scope: AdminProductListScope = "catalog",
) {
  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 20));
  const skip = (safePage - 1) * safePageSize;
  const searchWhere = buildAdminProductSearchWhere(search);
  const scopeWhere =
    scope === "archived"
      ? { archivedAt: { not: null } }
      : scope === "all"
        ? {}
        : { archivedAt: null };
  const where = { AND: [scopeWhere, searchWhere] };

  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip,
      take: safePageSize,
      select: ADMIN_LIST_SELECT,
    }),
  ]);

  const items = products.map((p) => decorateAdminListRow(p));
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));

  return {
    items,
    page: safePage,
    pageSize: safePageSize,
    total,
    totalPages,
    scope,
  };
}

type SizeGroupPricing = {
  priceMode: "ABSOLUTE" | "DELTA";
  options: { price: unknown }[];
};

/** Lowest customer-visible price before any discount — base, or smallest size. */
function actualStartingPrice(basePrice: unknown, sizeGroup: SizeGroupPricing | undefined) {
  const base = Number(basePrice);
  if (!sizeGroup || sizeGroup.options.length === 0) return base;
  const min = Math.min(...sizeGroup.options.map((o) => Number(o.price)));
  return sizeGroup.priceMode === "ABSOLUTE" ? min : base + min;
}

/**
 * Sale price as a fraction of the starting price. The storefront multiplies
 * every configured price (size, pounds, flavour, crust) by it. Null unless
 * 0 < discountedPrice < starting price.
 */
function priceFactor(actualStart: number, discountedPrice: unknown): number | null {
  if (discountedPrice == null) return null;
  const discounted = Number(discountedPrice);
  if (!(discounted > 0) || !(actualStart > 0) || discounted >= actualStart) return null;
  return discounted / actualStart;
}

const PUBLIC_CARD_SELECT = {
  id: true,
  slug: true,
  name: true,
  shortDescription: true,
  basePrice: true,
  discountedPrice: true,
  template: true,
  images: true,
  isAvailable: true,
  isFeatured: true,
  isEggless: true,
  isSpicy: true,
  isCustomizable: true,
  leadTimeHours: true,
  supportsSameDayDelivery: true,
  canBeDeliveredPanIndia: true,
  isHealthyTreat: true,
  categoryLinks: {
    select: { category: { select: { id: true, slug: true, name: true } } },
  },
  tags: {
    select: { id: true, slug: true, name: true, colorHex: true },
    orderBy: { name: "asc" as const },
  },
  flavors: {
    where: { isActive: true },
    select: { id: true, slug: true, name: true },
    orderBy: { sortOrder: "asc" as const },
  },
  // Read the size group's options so we can surface a "starts from" price
  // for variant-priced products (pizzas, etc.) where basePrice = 0.
  optionGroups: {
    where: { key: "size" },
    select: {
      priceMode: true,
      options: {
        where: { isActive: true },
        select: { price: true },
      },
    },
  },
} as const;

type PublicCardRow = {
  id: string;
  slug: string;
  name: string;
  shortDescription: string | null;
  basePrice: unknown;
  discountedPrice: unknown;
  template: "CAKE" | "PIZZA" | "OTHER";
  images: string[];
  isAvailable: boolean;
  isFeatured: boolean;
  isEggless: boolean;
  isSpicy: boolean;
  isCustomizable: boolean;
  leadTimeHours: number;
  supportsSameDayDelivery: boolean;
  canBeDeliveredPanIndia: boolean;
  isHealthyTreat: boolean;
  categoryLinks: {
    category: { id: string; slug: string; name: string };
  }[];
  tags: {
    id: string;
    slug: string;
    name: string;
    colorHex: string | null;
  }[];
  flavors: { id: string; slug: string; name: string }[];
  optionGroups: {
    priceMode: "ABSOLUTE" | "DELTA";
    options: { price: unknown }[];
  }[];
};

export type PublicCatalogSort = "featured" | "price_asc" | "price_desc";
export type PublicCatalogDiet = "veg" | "nonveg";
export type PublicCatalogHeat = "spicy" | "mild";

export type PublicCatalogFilters = {
  flavor?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: PublicCatalogSort;
  noCream?: boolean;
  fixedDesign?: boolean;
  diet?: PublicCatalogDiet;
  heat?: PublicCatalogHeat;
};

/** Parse storefront catalog query params (flavor / price / sort / dessert & savory chips). */
export function parsePublicCatalogFilters(query: Record<string, unknown>): PublicCatalogFilters {
  const flavor =
    typeof query.flavor === "string" && query.flavor.trim() ? query.flavor.trim() : undefined;

  const minRaw = query.minPrice != null ? Number(query.minPrice) : NaN;
  const maxRaw = query.maxPrice != null ? Number(query.maxPrice) : NaN;
  const minPrice = Number.isFinite(minRaw) && minRaw >= 0 ? minRaw : undefined;
  const maxPrice = Number.isFinite(maxRaw) && maxRaw >= 0 ? maxRaw : undefined;

  const sortRaw = typeof query.sort === "string" ? query.sort : undefined;
  const sort: PublicCatalogSort | undefined =
    sortRaw === "price_asc" || sortRaw === "price_desc" || sortRaw === "featured"
      ? sortRaw
      : undefined;

  const noCream = query.noCream === "1" || query.noCream === "true" || query.noCream === true;
  const fixedDesign = query.fixed === "1" || query.fixed === "true" || query.fixed === true;

  const dietRaw = typeof query.diet === "string" ? query.diet : undefined;
  const diet: PublicCatalogDiet | undefined =
    dietRaw === "veg" || dietRaw === "nonveg" ? dietRaw : undefined;

  const heatRaw = typeof query.heat === "string" ? query.heat : undefined;
  const heat: PublicCatalogHeat | undefined =
    heatRaw === "spicy" || heatRaw === "mild" ? heatRaw : undefined;

  return {
    flavor,
    minPrice,
    maxPrice,
    sort,
    noCream: noCream || undefined,
    fixedDesign: fixedDesign || undefined,
    diet,
    heat,
  };
}

const NO_CREAM_CATEGORY_SLUG = "no-cream-cakes";

function catalogAttributeWhere(filters: PublicCatalogFilters): Prisma.ProductWhereInput {
  const clauses: Prisma.ProductWhereInput[] = [];

  if (filters.flavor) {
    clauses.push({ flavors: { some: { slug: filters.flavor, isActive: true } } });
  }
  if (filters.noCream) {
    clauses.push({
      categoryLinks: { some: { category: { slug: NO_CREAM_CATEGORY_SLUG } } },
    });
  }
  if (filters.fixedDesign) {
    clauses.push({ isCustomizable: false });
  }
  if (filters.diet === "veg") {
    clauses.push({ isEggless: true });
  } else if (filters.diet === "nonveg") {
    clauses.push({ isEggless: false });
  }
  if (filters.heat === "spicy") {
    clauses.push({ isSpicy: true });
  } else if (filters.heat === "mild") {
    clauses.push({ isSpicy: false });
  }

  if (clauses.length === 0) return {};
  if (clauses.length === 1) return clauses[0]!;
  return { AND: clauses };
}

function needsStartingPricePostFilter(filters: PublicCatalogFilters) {
  return (
    filters.minPrice != null ||
    filters.maxPrice != null ||
    filters.sort === "price_asc" ||
    filters.sort === "price_desc"
  );
}

/**
 * Shared paginated listing: attribute filters hit the DB; price range / price sort
 * run after decorating `startingPrice` (variant-priced products can't sort by
 * basePrice alone). Fine for bakery-scale catalogues.
 */
async function listDecoratedPublicProducts(
  where: Prisma.ProductWhereInput,
  page = 1,
  pageSize = 12,
  filters: PublicCatalogFilters = {},
) {
  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.min(50, Math.max(1, Number(pageSize) || 12));
  const whereWithFilters: Prisma.ProductWhereInput = {
    AND: [where, catalogAttributeWhere(filters)],
  };
  const defaultOrder = [
    { isFeatured: "desc" as const },
    { sortOrder: "asc" as const },
    { createdAt: "desc" as const },
  ];

  if (!needsStartingPricePostFilter(filters)) {
    const [total, products] = await Promise.all([
      prisma.product.count({ where: whereWithFilters }),
      prisma.product.findMany({
        where: whereWithFilters,
        orderBy: defaultOrder,
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
        select: PUBLIC_CARD_SELECT,
      }),
    ]);

    return {
      items: products.map((p) => decorateCard(p as unknown as PublicCardRow)),
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages: Math.max(1, Math.ceil(total / safePageSize)),
    };
  }

  const products = await prisma.product.findMany({
    where: whereWithFilters,
    orderBy: defaultOrder,
    select: PUBLIC_CARD_SELECT,
  });

  let items = products.map((p) => decorateCard(p as unknown as PublicCardRow));

  if (filters.minPrice != null) {
    items = items.filter((p) => Number(p.startingPrice) >= filters.minPrice!);
  }
  if (filters.maxPrice != null) {
    items = items.filter((p) => Number(p.startingPrice) <= filters.maxPrice!);
  }

  if (filters.sort === "price_asc") {
    items = [...items].sort((a, b) => Number(a.startingPrice) - Number(b.startingPrice));
  } else if (filters.sort === "price_desc") {
    items = [...items].sort((a, b) => Number(b.startingPrice) - Number(a.startingPrice));
  }

  const total = items.length;
  const pageItems = items.slice((safePage - 1) * safePageSize, safePage * safePageSize);

  return {
    items: pageItems,
    total,
    page: safePage,
    pageSize: safePageSize,
    totalPages: Math.max(1, Math.ceil(total / safePageSize) || 1),
  };
}

// Adds `startingPrice` (min price the customer pays, after any discount) and
// `originalStartingPrice` (the struck-through price, null when not discounted).
function decorateCard(row: PublicCardRow) {
  const actualStart = actualStartingPrice(row.basePrice, row.optionGroups[0]);
  const factor = priceFactor(actualStart, row.discountedPrice);
  const { optionGroups: _drop, categoryLinks, discountedPrice: _discounted, ...rest } = row;
  return {
    ...rest,
    categories: categoryLinks.map((l) => l.category),
    startingPrice: (factor ? actualStart * factor : actualStart).toFixed(2),
    originalStartingPrice: factor ? actualStart.toFixed(2) : null,
  };
}

// Returns products for a category slug. If the slug is a top-level
// category, includes products from all its children so shoppers see
// everything under "Celebration Cakes" without picking a sub yet.
export async function listPublicProductsByCategorySlug(
  slug: string,
  page = 1,
  pageSize = 12,
  filters: PublicCatalogFilters = {},
) {
  const category = await prisma.category.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      parentId: true,
      children: {
        where: { isActive: true },
        select: { id: true },
      },
    },
  });
  if (!category) throw HttpError.notFound("Category not found");

  const categoryIds = [category.id, ...category.children.map((c) => c.id)];
  const where: Prisma.ProductWhereInput = {
    ...PUBLIC_LIST_WHERE,
    categoryLinks: { some: { categoryId: { in: categoryIds } } },
  };

  return listDecoratedPublicProducts(where, page, pageSize, filters);
}

// Products whose linked category (or its parent) belongs to this store slug.
export async function listPublicProductsByDepartmentSlug(
  slug: string,
  page = 1,
  pageSize = 12,
  filters: PublicCatalogFilters = {},
) {
  const department = await prisma.department.findFirst({
    where: { slug, isActive: true },
    select: { id: true, slug: true, name: true },
  });
  if (!department) throw HttpError.notFound("Store not found");

  const where: Prisma.ProductWhereInput = {
    ...PUBLIC_LIST_WHERE,
    categoryLinks: {
      some: {
        category: {
          isActive: true,
          OR: [
            { departmentId: department.id },
            { parent: { isActive: true, departmentId: department.id } },
          ],
        },
      },
    },
  };

  const pageResult = await listDecoratedPublicProducts(where, page, pageSize, filters);
  return { ...pageResult, department };
}

// All same-day-eligible products, ordered like the category listings. Client
// groups them by category — server just filters.
export async function listSameDayProducts() {
  const products = await prisma.product.findMany({
    where: {
      ...PUBLIC_LIST_WHERE,
      supportsSameDayDelivery: true,
    },
    orderBy: [{ isFeatured: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }],
    select: PUBLIC_CARD_SELECT,
  });

  return products.map((p) => decorateCard(p as unknown as PublicCardRow));
}

// All pan-India shippable products, ordered like the category listings.
export async function listPanIndiaProducts() {
  const products = await prisma.product.findMany({
    where: {
      ...PUBLIC_LIST_WHERE,
      canBeDeliveredPanIndia: true,
    },
    orderBy: [{ isFeatured: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }],
    select: PUBLIC_CARD_SELECT,
  });

  return products.map((p) => decorateCard(p as unknown as PublicCardRow));
}

// Products flagged for the Healthy Treats section. Orthogonal to same-day /
// pan-India — server just filters; the client groups by category.
export async function listHealthyTreatProducts() {
  const products = await prisma.product.findMany({
    where: {
      ...PUBLIC_LIST_WHERE,
      isHealthyTreat: true,
    },
    orderBy: [{ isFeatured: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }],
    select: PUBLIC_CARD_SELECT,
  });

  return products.map((p) => decorateCard(p as unknown as PublicCardRow));
}

// Tags flagged showOnHome drive the landing page's product sections, in
// sortOrder. Each tag gets its own query so a section's limit stays independent,
// and empty sections are dropped so the page never renders a bare heading.
export async function listHomeTagShowcase(limitPerTag = 8) {
  const tags = await prisma.tag.findMany({
    where: { showOnHome: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, slug: true, name: true, colorHex: true },
  });

  const safeLimit = Math.min(24, Math.max(1, Number(limitPerTag) || 8));

  const sections = await Promise.all(
    tags.map(async (tag) => {
      const products = await prisma.product.findMany({
        where: {
          ...PUBLIC_LIST_WHERE,
          tags: { some: { id: tag.id } },
        },
        orderBy: [{ isFeatured: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }],
        take: safeLimit,
        select: PUBLIC_CARD_SELECT,
      });

      return {
        tag: { slug: tag.slug, name: tag.name, colorHex: tag.colorHex },
        products: products.map((p) => decorateCard(p as unknown as PublicCardRow)),
      };
    }),
  );

  return sections.filter((section) => section.products.length > 0);
}

const HOME_FEATURED_LIMIT = 12;
const HOME_RAIL_LIMIT = 10;

// Live "Trending" highlights: active and inside their date window. Each row is
// hand-picked products first, then its category (with sub-categories) and tag,
// de-duplicated. Highlights left with no products are dropped.
async function listLiveHighlights(now = new Date()) {
  const highlights = await prisma.highlight.findMany({
    where: {
      isActive: true,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
      ],
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      title: true,
      tagline: true,
      themeColor: true,
      bannerImage: true,
      products: { select: { id: true } },
      category: {
        select: {
          id: true,
          slug: true,
          isActive: true,
          children: { where: { isActive: true }, select: { id: true } },
        },
      },
      tag: { select: { id: true, slug: true } },
    },
  });

  const order = [{ isFeatured: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }] as const;
  const sections = await Promise.all(
    highlights.map(async (h) => {
      const category = h.category?.isActive ? h.category : null;
      const [picked, fromCategory, fromTag] = await Promise.all([
        h.products.length
          ? prisma.product.findMany({
              where: { ...PUBLIC_LIST_WHERE, id: { in: h.products.map((p) => p.id) } },
              orderBy: [...order],
              take: HOME_RAIL_LIMIT,
              select: PUBLIC_CARD_SELECT,
            })
          : [],
        category
          ? prisma.product.findMany({
              where: {
                ...PUBLIC_LIST_WHERE,
                categoryLinks: {
                  some: {
                    categoryId: { in: [category.id, ...category.children.map((c) => c.id)] },
                  },
                },
              },
              orderBy: [...order],
              take: HOME_RAIL_LIMIT,
              select: PUBLIC_CARD_SELECT,
            })
          : [],
        h.tag
          ? prisma.product.findMany({
              where: { ...PUBLIC_LIST_WHERE, tags: { some: { id: h.tag.id } } },
              orderBy: [...order],
              take: HOME_RAIL_LIMIT,
              select: PUBLIC_CARD_SELECT,
            })
          : [],
      ]);

      const seen = new Set<string>();
      const products = [...picked, ...fromCategory, ...fromTag]
        .filter((p) => !seen.has(p.id) && seen.add(p.id))
        .slice(0, HOME_RAIL_LIMIT)
        .map((p) => decorateCard(p as unknown as PublicCardRow));

      return {
        id: h.id,
        title: h.title,
        tagline: h.tagline,
        themeColor: h.themeColor,
        bannerImage: h.bannerImage,
        seeAllTo: category ? `/category/${category.slug}` : h.tag ? `/tag/${h.tag.slug}` : null,
        products,
      };
    }),
  );

  return sections.filter((s) => s.products.length > 0);
}

// Everything the product-first landing page renders, in one round trip:
// featured picks, tag rails and category rails. Empty sections are dropped.
export async function listHomeSections() {
  const [featuredRows, tags, categories, highlights] = await Promise.all([
    prisma.product.findMany({
      where: { ...PUBLIC_LIST_WHERE, isFeatured: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      take: HOME_FEATURED_LIMIT,
      select: PUBLIC_CARD_SELECT,
    }),
    listHomeTagShowcase(HOME_RAIL_LIMIT),
    prisma.category.findMany({
      where: { showOnHome: true, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        slug: true,
        name: true,
        description: true,
        department: { select: { accentHex: true } },
        parent: { select: { department: { select: { accentHex: true } } } },
        children: { where: { isActive: true }, select: { id: true } },
      },
    }),
    listLiveHighlights(),
  ]);

  const categorySections = await Promise.all(
    categories.map(async (category) => {
      const categoryIds = [category.id, ...category.children.map((c) => c.id)];
      const products = await prisma.product.findMany({
        where: {
          ...PUBLIC_LIST_WHERE,
          categoryLinks: { some: { categoryId: { in: categoryIds } } },
        },
        orderBy: [{ isFeatured: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }],
        take: HOME_RAIL_LIMIT,
        select: PUBLIC_CARD_SELECT,
      });
      return {
        category: {
          slug: category.slug,
          name: category.name,
          description: category.description,
          accentHex:
            category.department?.accentHex ?? category.parent?.department?.accentHex ?? null,
        },
        products: products.map((p) => decorateCard(p as unknown as PublicCardRow)),
      };
    }),
  );

  return {
    featured: featuredRows.map((p) => decorateCard(p as unknown as PublicCardRow)),
    tags,
    categories: categorySections.filter((section) => section.products.length > 0),
    highlights,
  };
}

const MIN_PUBLIC_SEARCH_LENGTH = 2;

function buildPublicProductSearchWhere(search: string) {
  const q = search.trim();
  if (q.length < MIN_PUBLIC_SEARCH_LENGTH) return null;
  return {
    ...PUBLIC_LIST_WHERE,
    OR: [
      { name: { contains: q, mode: "insensitive" as const } },
      { slug: { contains: q, mode: "insensitive" as const } },
      { shortDescription: { contains: q, mode: "insensitive" as const } },
      { tags: { some: { name: { contains: q, mode: "insensitive" as const } } } },
      {
        categoryLinks: {
          some: {
            category: { name: { contains: q, mode: "insensitive" as const } },
          },
        },
      },
    ],
  };
}

/** Storefront free-text search. Short/empty queries return an empty page, not an error. */
export async function listPublicProductsBySearch(
  search: string,
  page = 1,
  pageSize = 12,
  filters: PublicCatalogFilters = {},
) {
  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.min(50, Math.max(1, Number(pageSize) || 12));
  const where = buildPublicProductSearchWhere(search);

  if (!where) {
    return {
      query: search.trim(),
      items: [] as ReturnType<typeof decorateCard>[],
      total: 0,
      page: safePage,
      pageSize: safePageSize,
      totalPages: 1,
    };
  }

  const pageResult = await listDecoratedPublicProducts(where, page, pageSize, filters);

  return {
    query: search.trim(),
    ...pageResult,
  };
}

// Paginated listing for a single tag, backing the section "view all" links.
export async function listPublicProductsByTagSlug(
  slug: string,
  page = 1,
  pageSize = 12,
  filters: PublicCatalogFilters = {},
) {
  const tag = await prisma.tag.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true, colorHex: true },
  });
  if (!tag) throw HttpError.notFound("Tag not found");

  const where: Prisma.ProductWhereInput = {
    ...PUBLIC_LIST_WHERE,
    tags: { some: { id: tag.id } },
  };

  const pageResult = await listDecoratedPublicProducts(where, page, pageSize, filters);

  return {
    tag: { slug: tag.slug, name: tag.name, colorHex: tag.colorHex },
    ...pageResult,
  };
}

// Full product detail for the PDP. Inactive products 404; out-of-stock still load.
export async function getPublicProductBySlug(slug: string) {
  const product = await prisma.product.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      name: true,
      shortDescription: true,
      description: true,
      images: true,
      basePrice: true,
      discountedPrice: true,
      productType: true,
      template: true,
      isCustomizable: true,
      isEggless: true,
      isSpicy: true,
      sellByPound: true,
      minGrams: true,
      maxGrams: true,
      allowCustomSize: true,
      supportsMessageOnCake: true,
      messageMaxLength: true,
      supportsSameDayDelivery: true,
      leadTimeHours: true,
      canBeDeliveredPanIndia: true,
      isHealthyTreat: true,
      gstRate: true,
      priceIsGstInclusive: true,
      allergens: true,
      isActive: true,
      isAvailable: true,
      categoryLinks: {
        select: {
          category: {
            select: {
              id: true,
              slug: true,
              name: true,
              parent: { select: { id: true, slug: true, name: true } },
            },
          },
        },
      },
      flavors: {
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: {
          id: true,
          slug: true,
          name: true,
          group: flavorGroupSelect,
          additionalAmount: true,
          isEggless: true,
          isSugarFree: true,
          isHealthy: true,
        },
      },
      toppings: {
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: {
          id: true,
          slug: true,
          name: true,
          kind: true,
          priceDelta: true,
          isVeg: true,
          imageUrl: true,
        },
      },
      addons: {
        where: { isActive: true },
        orderBy: [{ group: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
        select: {
          id: true,
          slug: true,
          name: true,
          group: true,
          priceDelta: true,
          imageUrl: true,
        },
      },
      optionGroups: {
        orderBy: { sortOrder: "asc" },
        select: {
          key: true,
          label: true,
          priceMode: true,
          selectionType: true,
          isRequired: true,
          options: {
            where: { isActive: true },
            orderBy: [{ sortOrder: "asc" }, { key: "asc" }],
            select: {
              id: true,
              key: true,
              label: true,
              price: true,
              weightGrams: true,
              diameterMm: true,
              imageUrl: true,
              isDefault: true,
            },
          },
        },
      },
      tags: {
        select: { id: true, slug: true, name: true, colorHex: true },
      },
    },
  });

  // Inactive products 404. Out-of-stock still load so the PDP can show Sold out.
  if (!product || !product.isActive) {
    throw HttpError.notFound("Product not found");
  }

  const gramsFilter: { gte?: number; lte?: number } = {};
  if (product.minGrams != null) gramsFilter.gte = product.minGrams;
  if (product.maxGrams != null) gramsFilter.lte = product.maxGrams;

  const sizes = product.sellByPound
    ? await prisma.cakeSize.findMany({
        where: {
          isActive: true,
          ...(Object.keys(gramsFilter).length ? { grams: gramsFilter } : {}),
        },
        orderBy: [{ sortOrder: "asc" }, { grams: "asc" }],
        select: {
          id: true,
          grams: true,
          label: true,
          servesText: true,
        },
      })
    : [];

  const { categoryLinks, addons: attachedAddons, flavors, ...rest } = product;
  const isCake = product.template === "CAKE";
  const categoryAddons = isCake
    ? await addonsDefaultedToCategories(categoryLinks.map((l) => l.category.id))
    : [];
  const factor = priceFactor(
    actualStartingPrice(
      product.basePrice,
      product.optionGroups.find((g) => g.key === "size"),
    ),
    product.discountedPrice,
  );

  return {
    ...rest,
    flavors: flavors.map(flattenFlavorGroup),
    discountedPrice: factor ? product.discountedPrice : null,
    priceFactor: factor,
    categories: categoryLinks.map((l) => l.category),
    addons: isCake ? mergeAddonsById(attachedAddons, categoryAddons) : [],
    sizes,
  };
}

const addonOfferSelect = {
  id: true,
  slug: true,
  name: true,
  group: true,
  priceDelta: true,
  imageUrl: true,
} as const;

/** Add-ons mapped to these categories or their parents (2-level tree). */
async function addonsDefaultedToCategories(categoryIds: string[]) {
  if (categoryIds.length === 0) return [];
  const rows = await prisma.category.findMany({
    where: { id: { in: categoryIds } },
    select: { id: true, parentId: true },
  });
  const scope = [
    ...new Set([
      ...categoryIds,
      ...rows.map((r) => r.parentId).filter((id): id is string => Boolean(id)),
    ]),
  ];
  return prisma.addon.findMany({
    where: {
      isActive: true,
      defaultCategories: { some: { id: { in: scope } } },
    },
    orderBy: [{ group: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: addonOfferSelect,
  });
}

function mergeAddonsById<T extends { id: string }>(attached: T[], fromCategories: T[]): T[] {
  const map = new Map<string, T>();
  for (const addon of fromCategories) map.set(addon.id, addon);
  for (const addon of attached) map.set(addon.id, addon);
  return [...map.values()];
}

export async function createProduct(input: CreateProductInput) {
  const {
    flavorIds,
    tagIds,
    sizeOptions,
    crustOptions,
    toppingIds,
    addonIds,
    categoryIds,
    ...productData
  } = input;

  const existingSlug = await prisma.product.findUnique({
    where: { slug: input.slug },
    select: { id: true },
  });
  if (existingSlug) throw HttpError.conflict("Slug already exists");

  const uniqueCategoryIds = await assertCategoryIds(categoryIds);

  const product = await prisma.product.create({
    data: {
      ...productData,
      ...cakeCustomization(input.template, productData.isSpicy, productData.supportsMessageOnCake),
      categoryLinks: {
        create: uniqueCategoryIds.map((categoryId) => ({ categoryId })),
      },
      flavors: flavorIds.length ? { connect: flavorIds.map((id) => ({ id })) } : undefined,
      tags: tagIds.length ? { connect: tagIds.map((id) => ({ id })) } : undefined,
      toppings: toppingIds?.length ? { connect: toppingIds.map((id) => ({ id })) } : undefined,
      addons:
        input.template === "CAKE" && addonIds?.length
          ? { connect: addonIds.map((id) => ({ id })) }
          : undefined,
    },
    select: {
      id: true,
      slug: true,
      name: true,
      basePrice: true,
      isActive: true,
      isAvailable: true,
      createdAt: true,
    },
  });

  await syncOptionGroup(product.id, "size", "Size", "ABSOLUTE", sizeOptions, input.images);
  await syncOptionGroup(product.id, "crust", "Crust", "DELTA", crustOptions, input.images);

  return product;
}

/** Lean row for CSV/XLS bulk create — categories by slug, images by URL. */
export const bulkProductRowSchema = z.object({
  name: z.string().trim().min(2),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, "Lowercase letters, digits, hyphens only")
    .optional()
    .nullable(),
  categorySlugs: z.array(z.string().trim().min(1)).min(1, "At least one category slug"),
  basePrice: z.coerce.number().nonnegative(),
  discountedPrice: discountedPriceField,
  template: z.enum(["CAKE", "PIZZA", "OTHER"]).default("CAKE"),
  productType: z.enum(["FIXED_VARIANTS", "CONFIGURABLE"]).default("CONFIGURABLE"),
  shortDescription: z.string().trim().max(300).optional().nullable(),
  images: z.array(z.string().url()).max(10).default([]),
  gstRate: z.coerce.number().min(0).max(28).optional(),
  hsnCode: z.string().trim().optional(),
  isEggless: z.boolean().optional(),
  isSpicy: z.boolean().optional(),
  sellByPound: z.boolean().optional(),
  allowCustomSize: z.boolean().optional(),
  supportsMessageOnCake: z.boolean().optional(),
  supportsSameDayDelivery: z.boolean().optional(),
  canBeDeliveredPanIndia: z.boolean().optional(),
  isActive: z.boolean().optional(),
  isAvailable: z.boolean().optional(),
  isFeatured: z.boolean().optional(),
  sortOrder: z.coerce.number().int().optional(),
  sizeOptions: z.array(optionSchema).optional(),
  crustOptions: z.array(optionSchema).optional(),
});

export type BulkProductRow = z.infer<typeof bulkProductRowSchema>;

export const bulkCreateProductsSchema = z.object({
  rows: z.array(bulkProductRowSchema).min(1).max(500),
  /** create = skip existing slugs; upsert = update by slug (backup restore). */
  mode: z.enum(["create", "upsert"]).default("create"),
});

export type BulkCreateProductsResult = {
  created: number;
  updated: number;
  skipped: number;
  errors: Array<{ row: number; name?: string; message: string }>;
};

function rowToCreateInput(
  row: BulkProductRow,
  slug: string,
  categoryIds: string[],
): CreateProductInput {
  return {
    name: row.name,
    slug,
    categoryIds,
    basePrice: row.basePrice,
    discountedPrice: row.discountedPrice ?? null,
    template: row.template,
    productType: row.productType,
    shortDescription: row.shortDescription ?? null,
    images: row.images ?? [],
    gstRate: row.gstRate ?? 5,
    hsnCode: row.hsnCode ?? "1905",
    priceIsGstInclusive: true,
    isEggless: row.isEggless ?? true,
    isSpicy: row.template === "CAKE" ? false : (row.isSpicy ?? false),
    sellByPound: row.template === "CAKE" ? (row.sellByPound ?? false) : false,
    supportsSameDayDelivery: row.supportsSameDayDelivery ?? false,
    canBeDeliveredPanIndia: row.canBeDeliveredPanIndia ?? false,
    isActive: row.isActive ?? true,
    isAvailable: row.isAvailable ?? true,
    isFeatured: row.isFeatured ?? false,
    sortOrder: row.sortOrder ?? 0,
    flavorIds: [],
    tagIds: [],
    isCustomizable: false,
    allowCustomSize: row.template === "CAKE" ? (row.allowCustomSize ?? false) : false,
    supportsMessageOnCake: row.template === "CAKE",
    messageMaxLength: 40,
    leadTimeHours: 0,
    isHealthyTreat: false,
    allergens: [],
    sizeOptions: row.template === "PIZZA" || row.template === "OTHER" ? row.sizeOptions : undefined,
    crustOptions: row.template === "PIZZA" ? row.crustOptions : undefined,
  };
}

export async function bulkCreateProducts(
  rows: BulkProductRow[],
  mode: "create" | "upsert" = "create",
): Promise<BulkCreateProductsResult> {
  const allSlugs = [...new Set(rows.flatMap((r) => r.categorySlugs.map((s) => s.trim())))];
  const categories = await prisma.category.findMany({
    where: { slug: { in: allSlugs } },
    select: { id: true, slug: true },
  });
  const categoryBySlug = new Map(categories.map((c) => [c.slug, c.id]));

  const result: BulkCreateProductsResult = {
    created: 0,
    updated: 0,
    skipped: 0,
    errors: [],
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const rowNum = i + 1;
    try {
      const categoryIds: string[] = [];
      for (const slug of row.categorySlugs) {
        const id = categoryBySlug.get(slug.trim());
        if (!id) {
          throw new Error(`Unknown category slug “${slug}”`);
        }
        if (!categoryIds.includes(id)) categoryIds.push(id);
      }

      const explicitSlug = row.slug?.trim() || null;
      const existing = explicitSlug
        ? await prisma.product.findUnique({
            where: { slug: explicitSlug },
            select: { id: true },
          })
        : null;

      if (existing) {
        if (mode === "create") {
          result.skipped += 1;
          result.errors.push({
            row: rowNum,
            name: row.name,
            message: `Slug “${explicitSlug}” already exists — skipped`,
          });
          continue;
        }
        await updateProduct(existing.id, {
          name: row.name,
          categoryIds,
          basePrice: row.basePrice,
          discountedPrice: row.discountedPrice,
          template: row.template,
          productType: row.productType,
          shortDescription: row.shortDescription ?? null,
          images: row.images ?? [],
          gstRate: row.gstRate,
          hsnCode: row.hsnCode,
          isEggless: row.isEggless,
          isSpicy: row.template === "CAKE" ? false : row.isSpicy,
          sellByPound: row.template === "CAKE" ? row.sellByPound : false,
          allowCustomSize: row.template === "CAKE" ? row.allowCustomSize : false,
          supportsMessageOnCake: row.template === "CAKE",
          supportsSameDayDelivery: row.supportsSameDayDelivery,
          canBeDeliveredPanIndia: row.canBeDeliveredPanIndia,
          isActive: row.isActive,
          isAvailable: row.isAvailable,
          isFeatured: row.isFeatured,
          sortOrder: row.sortOrder,
          sizeOptions:
            row.template === "PIZZA" || row.template === "OTHER" ? row.sizeOptions : undefined,
          crustOptions: row.template === "PIZZA" ? row.crustOptions : undefined,
        });
        result.updated += 1;
        continue;
      }

      const slug = explicitSlug || (await allocateUniqueSlug(row.name));
      await createProduct(rowToCreateInput(row, slug, categoryIds));
      result.created += 1;
    } catch (err) {
      result.skipped += 1;
      result.errors.push({
        row: rowNum,
        name: row.name,
        message: err instanceof Error ? err.message : "Failed to import",
      });
    }
  }

  return result;
}

/** Flat rows matching bulk import columns — for backup / template export. */
export type ProductSpreadsheetRow = {
  name: string;
  slug: string;
  categorySlugs: string;
  basePrice: number;
  discountedPrice: number | "";
  template: string;
  productType: string;
  shortDescription: string;
  images: string;
  gstRate: number;
  hsnCode: string;
  isEggless: boolean;
  isSpicy: boolean;
  sellByPound: boolean;
  supportsSameDayDelivery: boolean;
  canBeDeliveredPanIndia: boolean;
  isActive: boolean;
  isAvailable: boolean;
  isFeatured: boolean;
  sortOrder: number;
};

export async function exportProductsSpreadsheet(
  scope: AdminProductListScope = "all",
): Promise<ProductSpreadsheetRow[]> {
  const where =
    scope === "catalog"
      ? { archivedAt: null }
      : scope === "archived"
        ? { archivedAt: { not: null } }
        : {};

  const products = await prisma.product.findMany({
    where,
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      name: true,
      slug: true,
      basePrice: true,
      discountedPrice: true,
      template: true,
      productType: true,
      shortDescription: true,
      images: true,
      gstRate: true,
      hsnCode: true,
      isEggless: true,
      isSpicy: true,
      sellByPound: true,
      supportsSameDayDelivery: true,
      canBeDeliveredPanIndia: true,
      isActive: true,
      isAvailable: true,
      isFeatured: true,
      sortOrder: true,
      categoryLinks: {
        select: { category: { select: { slug: true } } },
      },
    },
  });

  return products.map((p) => ({
    name: p.name,
    slug: p.slug,
    categorySlugs: p.categoryLinks.map((l) => l.category.slug).join("; "),
    basePrice: Number(p.basePrice),
    discountedPrice: p.discountedPrice != null ? Number(p.discountedPrice) : "",
    template: p.template,
    productType: p.productType,
    shortDescription: p.shortDescription ?? "",
    images: p.images.join("; "),
    gstRate: Number(p.gstRate),
    hsnCode: p.hsnCode,
    isEggless: p.isEggless,
    isSpicy: p.isSpicy,
    sellByPound: p.sellByPound,
    supportsSameDayDelivery: p.supportsSameDayDelivery,
    canBeDeliveredPanIndia: p.canBeDeliveredPanIndia,
    isActive: p.isActive,
    isAvailable: p.isAvailable,
    isFeatured: p.isFeatured,
    sortOrder: p.sortOrder,
  }));
}

function slugifyProductName(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

async function allocateUniqueSlug(base: string) {
  const root = slugifyProductName(base) || "product";
  for (let n = 0; n < 50; n++) {
    const candidate = n === 0 ? root : `${root}-${n + 1}`;
    const taken = await prisma.product.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!taken) return candidate;
  }
  throw HttpError.conflict("Could not allocate a unique slug");
}

function stripOptionIds(
  options: Array<{
    key: string;
    label: string;
    price: number;
    weightGrams?: number | null;
    diameterMm?: number | null;
    imageUrl?: string | null;
    isDefault: boolean;
    isActive: boolean;
    sortOrder: number;
  }>,
) {
  return options.map(
    ({ key, label, price, weightGrams, diameterMm, imageUrl, isDefault, isActive, sortOrder }) => ({
      key,
      label,
      price,
      weightGrams: weightGrams ?? null,
      diameterMm: diameterMm ?? null,
      imageUrl: imageUrl ?? null,
      isDefault,
      isActive,
      sortOrder,
    }),
  );
}

/** Clone a product as a Draft with a unique slug. Reuses createProduct. */
export async function duplicateProduct(id: string) {
  const source = await getAdminProductById(id);
  const copyName = `${source.name} (copy)`;
  const slug = await allocateUniqueSlug(`${source.slug}-copy`);

  const input = createProductSchema.parse({
    name: copyName,
    slug,
    shortDescription: source.shortDescription,
    description: source.description,
    categoryIds: source.categoryIds,
    images: source.images,
    basePrice: Number(source.basePrice),
    discountedPrice: source.discountedPrice != null ? Number(source.discountedPrice) : null,
    productType: source.productType,
    template: source.template,
    isCustomizable: source.isCustomizable,
    isEggless: source.isEggless,
    isSpicy: source.isSpicy,
    sellByPound: source.sellByPound,
    minGrams: source.minGrams,
    maxGrams: source.maxGrams,
    allowCustomSize: source.allowCustomSize,
    supportsMessageOnCake: source.supportsMessageOnCake,
    messageMaxLength: source.messageMaxLength,
    supportsSameDayDelivery: source.supportsSameDayDelivery,
    leadTimeHours: source.leadTimeHours,
    canBeDeliveredPanIndia: source.canBeDeliveredPanIndia,
    isHealthyTreat: source.isHealthyTreat,
    gstRate: Number(source.gstRate),
    hsnCode: source.hsnCode,
    priceIsGstInclusive: source.priceIsGstInclusive,
    allergens: source.allergens,
    metaTitle: source.metaTitle,
    metaDescription: source.metaDescription,
    adminNotes: source.adminNotes,
    kitchenNotes: source.kitchenNotes,
    // Start as draft so staff can review before publishing.
    isActive: false,
    isAvailable: true,
    isFeatured: false,
    sortOrder: source.sortOrder,
    flavorIds: source.flavorIds,
    tagIds: source.tagIds,
    toppingIds: source.toppingIds,
    addonIds: source.addonIds,
    sizeOptions: source.template !== "CAKE" ? stripOptionIds(source.sizeOptions) : undefined,
    crustOptions: source.template === "PIZZA" ? stripOptionIds(source.crustOptions) : undefined,
  });

  return createProduct(input);
}

// Replaces the full OptionGroup for a given key. Passing undefined leaves it alone;
// passing [] removes the group entirely.
async function syncOptionGroup(
  productId: string,
  key: string,
  label: string,
  priceMode: "ABSOLUTE" | "DELTA",
  options: Array<z.infer<typeof optionSchema>> | undefined,
  productImages: string[],
) {
  if (options === undefined) return;
  const images = new Set(productImages);
  await prisma.optionGroup.deleteMany({ where: { productId, key } });
  if (!options.length) return;
  await prisma.optionGroup.create({
    data: {
      productId,
      key,
      label,
      selectionType: "SINGLE",
      priceMode,
      isRequired: true,
      sortOrder: 0,
      options: {
        create: options.map((o) => ({
          key: o.key,
          label: o.label,
          price: o.price,
          weightGrams: o.weightGrams ?? null,
          diameterMm: o.diameterMm ?? null,
          imageUrl: o.imageUrl && images.has(o.imageUrl) ? o.imageUrl : null,
          isDefault: o.isDefault,
          isActive: o.isActive,
          sortOrder: o.sortOrder,
        })),
      },
    },
  });
}

export const updateProductSchema = createProductSchema.partial();
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

async function assertCategoryIds(ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    throw HttpError.badRequest("Pick at least one category");
  }
  const found = await prisma.category.findMany({
    where: { id: { in: unique } },
    select: { id: true },
  });
  if (found.length !== unique.length) {
    throw HttpError.badRequest("Category not found");
  }
  return unique;
}

export async function getAdminProductById(id: string) {
  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      categoryLinks: {
        select: { category: { select: { id: true, name: true, slug: true } } },
      },
      flavors: { select: { id: true } },
      tags: { select: { id: true } },
      toppings: { select: { id: true } },
      addons: { select: { id: true } },
      optionGroups: {
        orderBy: { sortOrder: "asc" },
        include: {
          options: { orderBy: [{ sortOrder: "asc" }, { key: "asc" }] },
        },
      },
      variants: {
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
      },
    },
  });
  if (!product) throw HttpError.notFound("Product not found");

  const mapOption = (o: (typeof product.optionGroups)[0]["options"][0]) => ({
    id: o.id,
    key: o.key,
    label: o.label,
    price: Number(o.price),
    weightGrams: o.weightGrams,
    diameterMm: o.diameterMm,
    imageUrl: o.imageUrl,
    isDefault: o.isDefault,
    isActive: o.isActive,
    sortOrder: o.sortOrder,
  });

  const optionGroups = product.optionGroups.map((g) => ({
    id: g.id,
    key: g.key,
    label: g.label,
    priceMode: g.priceMode,
    selectionType: g.selectionType,
    isRequired: g.isRequired,
    sortOrder: g.sortOrder,
    options: g.options.filter((o) => o.isActive).map(mapOption),
  }));

  const sizeGroup = optionGroups.find((g) => g.key === "size");
  const crustGroup = optionGroups.find((g) => g.key === "crust");

  const {
    flavors,
    tags,
    toppings,
    addons,
    optionGroups: _optionGroups,
    variants,
    categoryLinks,
    ...rest
  } = product;

  const isCake = rest.template === "CAKE";
  const categoryAddonIds = isCake
    ? (await addonsDefaultedToCategories(categoryLinks.map((l) => l.category.id))).map((a) => a.id)
    : [];
  const discountedPrice = rest.discountedPrice != null ? Number(rest.discountedPrice) : null;

  return {
    ...rest,
    discountedPrice,
    priceFactor: priceFactor(actualStartingPrice(rest.basePrice, sizeGroup), discountedPrice),
    categoryIds: categoryLinks.map((l) => l.category.id),
    categories: categoryLinks.map((l) => l.category),
    flavorIds: flavors.map((f) => f.id),
    tagIds: tags.map((t) => t.id),
    toppingIds: toppings.map((t) => t.id),
    addonIds: addons.map((a) => a.id),
    offeredAddonIds: isCake ? [...new Set([...addons.map((a) => a.id), ...categoryAddonIds])] : [],
    optionGroups,
    sizeOptions: sizeGroup?.options ?? [],
    crustOptions: crustGroup?.options ?? [],
    fixedVariants: variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      label: v.label,
      price: Number(v.price),
      attributes: v.attributes as Record<string, unknown> | null,
      isActive: v.isActive,
      isAvailable: v.isAvailable,
      sortOrder: v.sortOrder,
    })),
  };
}

export async function updateProduct(id: string, input: UpdateProductInput) {
  const {
    flavorIds,
    tagIds,
    toppingIds,
    addonIds,
    sizeOptions,
    crustOptions,
    categoryIds,
    slug,
    ...rest
  } = input;

  const existing = await prisma.product.findUnique({
    where: { id },
    select: { id: true, archivedAt: true, template: true },
  });
  if (!existing) throw HttpError.notFound("Product not found");

  if (slug) {
    const dup = await prisma.product.findFirst({
      where: { slug, NOT: { id } },
      select: { id: true },
    });
    if (dup) throw HttpError.conflict("Slug already exists");
  }

  let uniqueCategoryIds: string[] | undefined;
  if (categoryIds !== undefined) {
    uniqueCategoryIds = await assertCategoryIds(categoryIds);
  }

  // Reactivating from the form clears archive so the product can go live again.
  const clearArchive = rest.isActive === true && existing.archivedAt != null;

  const template = rest.template ?? existing.template;
  const updated = await prisma.product.update({
    where: { id },
    data: {
      ...rest,
      ...(template === "CAKE"
        ? cakeCustomization("CAKE", false, true)
        : rest.template
          ? { supportsMessageOnCake: false }
          : {}),
      ...(clearArchive ? { archivedAt: null } : {}),
      ...(slug ? { slug } : {}),
      ...(uniqueCategoryIds
        ? {
            categoryLinks: {
              deleteMany: {},
              create: uniqueCategoryIds.map((categoryId) => ({
                categoryId,
              })),
            },
          }
        : {}),
      ...(flavorIds !== undefined
        ? { flavors: { set: flavorIds.map((fid) => ({ id: fid })) } }
        : {}),
      ...(tagIds !== undefined ? { tags: { set: tagIds.map((tid) => ({ id: tid })) } } : {}),
      ...(toppingIds !== undefined
        ? { toppings: { set: toppingIds.map((tid) => ({ id: tid })) } }
        : {}),
      ...(addonIds !== undefined
        ? { addons: { set: template === "CAKE" ? addonIds.map((aid) => ({ id: aid })) : [] } }
        : {}),
    },
    select: {
      id: true,
      slug: true,
      name: true,
      basePrice: true,
      isActive: true,
      isAvailable: true,
      updatedAt: true,
      images: true,
    },
  });

  const { images, ...result } = updated;
  await syncOptionGroup(id, "size", "Size", "ABSOLUTE", sizeOptions, images);
  await syncOptionGroup(id, "crust", "Crust", "DELTA", crustOptions, images);

  return result;
}

export async function archiveProduct(id: string) {
  const existing = await prisma.product.findUnique({
    where: { id },
    select: { id: true, archivedAt: true },
  });
  if (!existing) throw HttpError.notFound("Product not found");
  if (existing.archivedAt) {
    return prisma.product.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        slug: true,
        name: true,
        isActive: true,
        archivedAt: true,
      },
    });
  }

  return prisma.product.update({
    where: { id },
    data: {
      archivedAt: new Date(),
      isActive: false,
      isFeatured: false,
    },
    select: {
      id: true,
      slug: true,
      name: true,
      isActive: true,
      archivedAt: true,
    },
  });
}

export async function unarchiveProduct(id: string) {
  const existing = await prisma.product.findUnique({
    where: { id },
    select: { id: true, archivedAt: true },
  });
  if (!existing) throw HttpError.notFound("Product not found");
  if (!existing.archivedAt) {
    return prisma.product.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        slug: true,
        name: true,
        isActive: true,
        archivedAt: true,
      },
    });
  }

  // Restores to draft — staff turn Active back on when ready.
  return prisma.product.update({
    where: { id },
    data: { archivedAt: null },
    select: {
      id: true,
      slug: true,
      name: true,
      isActive: true,
      archivedAt: true,
    },
  });
}

export async function deleteProduct(id: string) {
  const existing = await prisma.product.findUnique({
    where: { id },
    select: { id: true, name: true },
  });
  if (!existing) throw HttpError.notFound("Product not found");

  // Order items snapshot product fields and have no FK; order-link items SetNull.
  await prisma.product.delete({ where: { id } });
  return { id: existing.id, name: existing.name };
}
