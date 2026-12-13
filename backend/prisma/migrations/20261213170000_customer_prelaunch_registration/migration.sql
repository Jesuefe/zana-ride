ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "publicId" TEXT;
UPDATE "User" SET "publicId" = 'ZANA-' || upper(replace(gen_random_uuid()::text, '-', '')) WHERE "publicId" IS NULL;
ALTER TABLE "User" ALTER COLUMN "publicId" SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "User_publicId_key" ON "User"("publicId");
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "marketingConsent" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "marketingConsentAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "User_role_marketingConsent_createdAt_idx" ON "User"("role", "marketingConsent", "createdAt");
