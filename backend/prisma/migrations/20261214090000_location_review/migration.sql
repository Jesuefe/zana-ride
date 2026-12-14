-- Additive: admins can turn down a merchant's map pin and say why.
ALTER TYPE "LocationStatus" ADD VALUE IF NOT EXISTS 'REJECTED';
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "locationRejectionReason" TEXT;
