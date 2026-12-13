-- Phase 1: admin-verified merchant coordinates + branches. Additive only.
-- Rollback: DROP TABLE "MerchantBranch"; ALTER TABLE "Merchant" DROP COLUMN "locationStatus", DROP COLUMN "locationVerifiedAt", DROP COLUMN "locationVerifiedById"; DROP TYPE "LocationStatus";
DO $$ BEGIN
  CREATE TYPE "LocationStatus" AS ENUM ('UNSET', 'PENDING_VERIFICATION', 'VERIFIED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "locationStatus" "LocationStatus" NOT NULL DEFAULT 'UNSET';
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "locationVerifiedAt" TIMESTAMP(3);
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "locationVerifiedById" TEXT;

-- Existing self-entered coordinates are NOT trusted: they wait for admin verification.
UPDATE "Merchant" SET "locationStatus" = 'PENDING_VERIFICATION'
  WHERE "locationStatus" = 'UNSET' AND "businessLat" IS NOT NULL AND "businessLng" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "MerchantBranch" (
  "id" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "address" TEXT,
  "lat" DOUBLE PRECISION,
  "lng" DOUBLE PRECISION,
  "locationStatus" "LocationStatus" NOT NULL DEFAULT 'UNSET',
  "locationVerifiedAt" TIMESTAMP(3),
  "locationVerifiedById" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MerchantBranch_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "MerchantBranch_merchantId_idx" ON "MerchantBranch"("merchantId");
CREATE INDEX IF NOT EXISTS "MerchantBranch_locationStatus_active_lat_lng_idx" ON "MerchantBranch"("locationStatus", "active", "lat", "lng");
CREATE INDEX IF NOT EXISTS "Merchant_locationStatus_status_idx" ON "Merchant"("locationStatus", "status");
DO $$ BEGIN
  ALTER TABLE "MerchantBranch" ADD CONSTRAINT "MerchantBranch_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
