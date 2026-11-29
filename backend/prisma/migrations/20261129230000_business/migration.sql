CREATE TABLE IF NOT EXISTS "BusinessAccount" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "billingEmail" TEXT NOT NULL, "taxId" TEXT, "status" TEXT NOT NULL DEFAULT 'ACTIVE', "monthlyCap" INTEGER, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS "BusinessMember" ("id" TEXT PRIMARY KEY, "businessId" TEXT NOT NULL REFERENCES "BusinessAccount"("id") ON DELETE CASCADE, "userId" TEXT NOT NULL REFERENCES "User"("id"), "role" TEXT NOT NULL DEFAULT 'RIDER', "monthlyCap" INTEGER, "active" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX IF NOT EXISTS "BusinessMember_businessId_userId_key" ON "BusinessMember"("businessId","userId");
CREATE INDEX IF NOT EXISTS "BusinessMember_userId_idx" ON "BusinessMember"("userId");
CREATE TABLE IF NOT EXISTS "BusinessInvoice" ("id" TEXT PRIMARY KEY, "businessId" TEXT NOT NULL REFERENCES "BusinessAccount"("id") ON DELETE CASCADE, "number" TEXT NOT NULL, "periodStart" TIMESTAMP(3) NOT NULL, "periodEnd" TIMESTAMP(3) NOT NULL, "rides" INTEGER NOT NULL, "total" INTEGER NOT NULL, "status" TEXT NOT NULL DEFAULT 'ISSUED', "sentAt" TIMESTAMP(3), "paidAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX IF NOT EXISTS "BusinessInvoice_number_key" ON "BusinessInvoice"("number");
CREATE UNIQUE INDEX IF NOT EXISTS "BusinessInvoice_businessId_periodStart_key" ON "BusinessInvoice"("businessId","periodStart");
ALTER TABLE "Trip" ADD COLUMN IF NOT EXISTS "businessId" TEXT REFERENCES "BusinessAccount"("id");
