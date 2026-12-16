-- Formal account-deletion requests, worked by Operations. Additive only.
CREATE TABLE "AccountDeletionRequest" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "requestedVia" TEXT NOT NULL DEFAULT 'APP',
  "requestedByStaffId" TEXT,
  "reason" TEXT,
  "walletBalanceAtRequest" INTEGER NOT NULL DEFAULT 0,
  "payoutAmount" INTEGER,
  "payoutMethod" TEXT,
  "payoutReference" TEXT,
  "payoutPhone" TEXT,
  "payoutAt" TIMESTAMP(3),
  "payoutByStaffId" TEXT,
  "handledByStaffId" TEXT,
  "handledByName" TEXT,
  "note" TEXT,
  "chatId" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AccountDeletionRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AccountDeletionRequest_userId_status_idx" ON "AccountDeletionRequest"("userId", "status");
CREATE INDEX "AccountDeletionRequest_status_createdAt_idx" ON "AccountDeletionRequest"("status", "createdAt");
