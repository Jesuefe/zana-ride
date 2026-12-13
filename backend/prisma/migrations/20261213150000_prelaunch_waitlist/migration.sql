CREATE TABLE IF NOT EXISTS "WaitlistEntry" (
  "id" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "city" TEXT NOT NULL DEFAULT 'Kigali',
  "preferredNotificationChannel" TEXT NOT NULL DEFAULT 'WHATSAPP',
  "referralCode" TEXT NOT NULL,
  "referredByCode" TEXT,
  "marketingConsent" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "WaitlistEntry_phone_key" ON "WaitlistEntry"("phone");
CREATE UNIQUE INDEX IF NOT EXISTS "WaitlistEntry_referralCode_key" ON "WaitlistEntry"("referralCode");
CREATE INDEX IF NOT EXISTS "WaitlistEntry_createdAt_idx" ON "WaitlistEntry"("createdAt");
CREATE INDEX IF NOT EXISTS "WaitlistEntry_referredByCode_idx" ON "WaitlistEntry"("referredByCode");
