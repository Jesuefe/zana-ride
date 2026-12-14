-- Spice level choice for dishes. Additive.
-- Rollback: ALTER TABLE "OrderItem" DROP COLUMN "spiceLevel"; ALTER TABLE "Product" DROP COLUMN "spiceLevels";
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "spiceLevels" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "spiceLevel" TEXT;
