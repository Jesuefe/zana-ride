-- Merchant storefront controls + order cancellation reason. Additive only.
-- Rollback:
--   ALTER TABLE "Merchant" DROP COLUMN "isOpen", DROP COLUMN "openingHours", DROP COLUMN "featured", DROP COLUMN "featuredRank";
--   ALTER TABLE "Order" DROP COLUMN "cancelReason", DROP COLUMN "cancelledBy";
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "isOpen" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "openingHours" JSONB;
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "featured" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "featuredRank" INTEGER;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "cancelReason" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "cancelledBy" TEXT;
