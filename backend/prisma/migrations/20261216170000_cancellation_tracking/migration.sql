-- Cancellation tracking and driver holds (additive)
ALTER TABLE "Driver" ADD COLUMN "holdUntil" TIMESTAMP(3),
ADD COLUMN "holdReason" TEXT;

CREATE TABLE "TripCancellation" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "cancelledBy" TEXT NOT NULL,
    "userId" TEXT,
    "customerId" TEXT NOT NULL,
    "driverId" TEXT,
    "stage" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TripCancellation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TripCancellation_tripId_key" ON "TripCancellation"("tripId");
CREATE INDEX "TripCancellation_customerId_createdAt_idx" ON "TripCancellation"("customerId", "createdAt");
CREATE INDEX "TripCancellation_driverId_createdAt_idx" ON "TripCancellation"("driverId", "createdAt");
CREATE INDEX "TripCancellation_createdAt_idx" ON "TripCancellation"("createdAt");
