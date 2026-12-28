-- AlterTable
ALTER TABLE "PlatformPayout" ADD COLUMN "orderCount" INTEGER,
ADD COLUMN "grossOrderValue" DECIMAL(10,2),
ADD COLUMN "discountsPromotions" DECIMAL(10,2),
ADD COLUMN "netOrderValue" DECIMAL(10,2),
ADD COLUMN "serviceFee" DECIMAL(10,2),
ADD COLUMN "investmentGrowth" DECIMAL(10,2),
ADD COLUMN "taxDeductions" DECIMAL(10,2),
ADD COLUMN "refundsAdditions" DECIMAL(10,2),
ADD COLUMN "penaltiesOther" DECIMAL(10,2);
