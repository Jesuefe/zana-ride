-- Additive: signed outbound webhooks for delivery partners
ALTER TABLE "FoodDeliveryPartner" ADD COLUMN "webhookUrl" TEXT;
ALTER TABLE "FoodDeliveryPartner" ADD COLUMN "webhookSecretVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Delivery" ADD COLUMN "partnerNotifiedStatus" TEXT;

CREATE TABLE "PartnerWebhookEvent" (
    "id" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "deliveryId" TEXT,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "lastHttpCode" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    CONSTRAINT "PartnerWebhookEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PartnerWebhookEvent_status_nextAttemptAt_idx" ON "PartnerWebhookEvent"("status", "nextAttemptAt");
CREATE INDEX "PartnerWebhookEvent_partnerId_createdAt_idx" ON "PartnerWebhookEvent"("partnerId", "createdAt");
ALTER TABLE "PartnerWebhookEvent" ADD CONSTRAINT "PartnerWebhookEvent_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "FoodDeliveryPartner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
