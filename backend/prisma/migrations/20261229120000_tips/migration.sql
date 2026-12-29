-- Tips: additive only.
CREATE TABLE "Tip" (
    "id" TEXT NOT NULL,
    "tripId" TEXT,
    "deliveryId" TEXT,
    "customerId" TEXT NOT NULL,
    "driverUserId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "providerRef" TEXT,
    "flagged" BOOLEAN NOT NULL DEFAULT false,
    "flagReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "Tip_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Tip_tripId_key" ON "Tip"("tripId");
CREATE UNIQUE INDEX "Tip_deliveryId_key" ON "Tip"("deliveryId");
CREATE UNIQUE INDEX "Tip_providerRef_key" ON "Tip"("providerRef");
CREATE INDEX "Tip_driverUserId_createdAt_idx" ON "Tip"("driverUserId", "createdAt");
CREATE INDEX "Tip_customerId_createdAt_idx" ON "Tip"("customerId", "createdAt");
CREATE INDEX "Tip_flagged_createdAt_idx" ON "Tip"("flagged", "createdAt");
