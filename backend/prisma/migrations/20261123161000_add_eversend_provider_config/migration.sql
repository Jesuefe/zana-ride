CREATE TABLE "PaymentProviderConfig" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "environment" TEXT NOT NULL DEFAULT 'sandbox',
  "clientIdEncrypted" TEXT,
  "clientSecretEncrypted" TEXT,
  "clientIdHint" TEXT,
  "configured" BOOLEAN NOT NULL DEFAULT false,
  "lastTestedAt" TIMESTAMP(3),
  "lastTestStatus" TEXT,
  "updatedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PaymentProviderConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PaymentProviderConfig_provider_key" ON "PaymentProviderConfig"("provider");
