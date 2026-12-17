ALTER TABLE "RiderRegistration" ADD COLUMN IF NOT EXISTS "convertedUserId" TEXT;
ALTER TABLE "RiderRegistration" ADD COLUMN IF NOT EXISTS "convertedAt" TIMESTAMP(3);
