-- Additive. Rollback: ALTER TABLE "Delivery" DROP COLUMN "vehicleType";
ALTER TABLE "Delivery" ADD COLUMN IF NOT EXISTS "vehicleType" TEXT NOT NULL DEFAULT 'MOTO';
