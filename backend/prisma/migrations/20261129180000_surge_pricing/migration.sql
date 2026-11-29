ALTER TABLE "Trip" ADD COLUMN IF NOT EXISTS "surgeMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1;
ALTER TABLE "Trip" ADD COLUMN IF NOT EXISTS "surgeReason" TEXT;
CREATE TABLE IF NOT EXISTS "SurgeRule" (
  "id" TEXT NOT NULL, "name" TEXT NOT NULL, "reason" TEXT NOT NULL DEFAULT 'MANUAL',
  "city" TEXT, "zoneId" TEXT, "serviceTypes" TEXT[] DEFAULT ARRAY['ALL']::TEXT[],
  "multiplier" DOUBLE PRECISION NOT NULL, "daysOfWeek" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
  "startMinute" INTEGER, "endMinute" INTEGER, "lastWeekOfMonthOnly" BOOLEAN NOT NULL DEFAULT false,
  "startsAt" TIMESTAMP(3), "endsAt" TIMESTAMP(3), "active" BOOLEAN NOT NULL DEFAULT true,
  "createdBy" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SurgeRule_pkey" PRIMARY KEY ("id"));
CREATE INDEX IF NOT EXISTS "SurgeRule_active_idx" ON "SurgeRule"("active");
CREATE INDEX IF NOT EXISTS "SurgeRule_zoneId_idx" ON "SurgeRule"("zoneId");
CREATE TABLE IF NOT EXISTS "SurgeSettings" (
  "id" TEXT NOT NULL DEFAULT 'default', "enabled" BOOLEAN NOT NULL DEFAULT true,
  "demandEnabled" BOOLEAN NOT NULL DEFAULT true, "maxMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.8,
  "bikeMaxMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.5, "updatedBy" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SurgeSettings_pkey" PRIMARY KEY ("id"));
