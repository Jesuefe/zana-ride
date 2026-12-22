CREATE TABLE IF NOT EXISTS "ShieldPairing" (
  "id" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShieldPairing_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ShieldPairing_codeHash_key" ON "ShieldPairing"("codeHash");

CREATE TABLE IF NOT EXISTS "ShieldDevice" (
  "id" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "fcmToken" TEXT,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShieldDevice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ShieldDevice_tokenHash_key" ON "ShieldDevice"("tokenHash");
CREATE INDEX IF NOT EXISTS "ShieldDevice_revokedAt_idx" ON "ShieldDevice"("revokedAt");

CREATE TABLE IF NOT EXISTS "ShieldHeartbeat" (
  "source" TEXT NOT NULL,
  "ok" BOOLEAN NOT NULL DEFAULT true,
  "detail" TEXT,
  "metrics" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShieldHeartbeat_pkey" PRIMARY KEY ("source")
);
