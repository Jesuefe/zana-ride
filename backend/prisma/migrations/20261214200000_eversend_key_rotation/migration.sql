ALTER TABLE "PaymentProviderConfig" ADD COLUMN IF NOT EXISTS "credentialsRotatedAt" TIMESTAMP(3);
