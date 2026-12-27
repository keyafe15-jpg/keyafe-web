-- CreateTable
CREATE TABLE "PayoutOutlet" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "label" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayoutOutlet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PayoutOutlet_platform_restaurantId_key" ON "PayoutOutlet"("platform", "restaurantId");

-- CreateIndex
CREATE INDEX "PayoutOutlet_platform_archivedAt_idx" ON "PayoutOutlet"("platform", "archivedAt");

-- AlterTable
ALTER TABLE "PlatformPayout" ADD COLUMN "outletId" TEXT;

ALTER TABLE "PlatformPayout" ALTER COLUMN "platform" TYPE TEXT USING (
  CASE "platform"::text
    WHEN 'SWIGGY' THEN 'Swiggy'
    WHEN 'ZOMATO' THEN 'Zomato'
    WHEN 'OTHER' THEN 'Other'
    ELSE "platform"::text
  END
);

DROP TYPE "PayoutPlatform";

INSERT INTO "PayoutOutlet" ("id", "platform", "companyName", "restaurantId", "createdAt", "updatedAt")
SELECT
  'po_' || md5(p."platform" || E'\n' || p."restaurantId"),
  p."platform",
  MIN(p."companyName"),
  p."restaurantId",
  NOW(),
  NOW()
FROM "PlatformPayout" p
GROUP BY p."platform", p."restaurantId"
ON CONFLICT ("platform", "restaurantId") DO NOTHING;

UPDATE "PlatformPayout" AS pp
SET "outletId" = o."id"
FROM "PayoutOutlet" AS o
WHERE pp."outletId" IS NULL
  AND pp."platform" = o."platform"
  AND pp."restaurantId" = o."restaurantId";

-- AddForeignKey
ALTER TABLE "PlatformPayout" ADD CONSTRAINT "PlatformPayout_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "PayoutOutlet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "PlatformPayout_outletId_idx" ON "PlatformPayout"("outletId");
