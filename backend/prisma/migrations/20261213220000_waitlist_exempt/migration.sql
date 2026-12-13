-- Rollback: ALTER TABLE "User" DROP COLUMN "waitlistExempt", DROP COLUMN "waitlistExemptNote";
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "waitlistExempt" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "waitlistExemptNote" TEXT;
