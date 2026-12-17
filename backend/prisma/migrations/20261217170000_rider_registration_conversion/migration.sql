ALTER TABLE "RiderRegistration" ADD COLUMN IF NOT EXISTS "convertedUserId" TEXT;
ALTER TABLE "RiderRegistration" ADD COLUMN IF NOT EXISTS "convertedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "RiderRegistration_convertedUserId_key" ON "RiderRegistration"("convertedUserId");
