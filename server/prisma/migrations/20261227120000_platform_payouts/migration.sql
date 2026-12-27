-- CreateEnum
CREATE TYPE "PayoutPlatform" AS ENUM ('SWIGGY', 'ZOMATO', 'OTHER');

-- CreateTable
CREATE TABLE "PlatformPayout" (
    "id" TEXT NOT NULL,
    "platform" "PayoutPlatform" NOT NULL,
    "payoutDate" DATE NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "companyName" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "periodFrom" DATE,
    "periodTo" DATE,
    "notes" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "voidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlatformPayout_payoutDate_idx" ON "PlatformPayout"("payoutDate");

-- CreateIndex
CREATE INDEX "PlatformPayout_platform_payoutDate_idx" ON "PlatformPayout"("platform", "payoutDate");

-- CreateIndex
CREATE INDEX "PlatformPayout_companyName_idx" ON "PlatformPayout"("companyName");

-- AddForeignKey
ALTER TABLE "PlatformPayout" ADD CONSTRAINT "PlatformPayout_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
