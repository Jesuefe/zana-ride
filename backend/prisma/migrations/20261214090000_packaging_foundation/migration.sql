-- Packaging release 1: merchant business type and packaging tables. Additive only.
-- Rollback: rollback.sql in this folder, run BEFORE starting an older build.
DO $$ BEGIN
  CREATE TYPE "BusinessType" AS ENUM ('RESTAURANT', 'RETAIL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "PackagingMovementType" AS ENUM ('RECEIVED', 'DISPATCHED', 'RESERVED', 'RELEASED', 'USED', 'DAMAGED', 'RETURNED', 'COUNT', 'ADJUSTMENT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "PackagingRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'PREPARING', 'DISPATCHED', 'PARTIALLY_DELIVERED', 'DELIVERED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "PackagingOwner" AS ENUM ('ZANA', 'MERCHANT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "PackagingTransactionType" AS ENUM ('SALE', 'REFUND', 'COST');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "businessType" "BusinessType";
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "businessTypeConfirmedAt" TIMESTAMP(3);
ALTER TABLE "Merchant" ADD COLUMN IF NOT EXISTS "businessTypeConfirmedById" TEXT;
CREATE TABLE IF NOT EXISTS "PackagingProduct" (
  "id" TEXT NOT NULL,
  "ownerKey" TEXT NOT NULL DEFAULT 'ZANA',
  "merchantId" TEXT,
  "name" TEXT NOT NULL,
  "sku" TEXT,
  "category" TEXT,
  "description" TEXT,
  "imageUrl" TEXT,
  "size" TEXT,
  "unit" TEXT NOT NULL DEFAULT 'piece',
  "costPrice" INTEGER,
  "price" INTEGER,
  "minStock" INTEGER NOT NULL DEFAULT 0,
  "supplier" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PackagingProduct_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "PackagingRule" (
  "id" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "productId" TEXT,
  "scopeKey" TEXT NOT NULL,
  "packagingId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "mandatory" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PackagingRule_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "PackagingStock" (
  "id" TEXT NOT NULL,
  "locationKey" TEXT NOT NULL,
  "merchantId" TEXT,
  "packagingId" TEXT NOT NULL,
  "onHand" INTEGER NOT NULL DEFAULT 0,
  "reserved" INTEGER NOT NULL DEFAULT 0,
  "minLevel" INTEGER NOT NULL DEFAULT 0,
  "targetLevel" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PackagingStock_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "PackagingMovement" (
  "id" TEXT NOT NULL,
  "locationKey" TEXT NOT NULL,
  "merchantId" TEXT,
  "packagingId" TEXT NOT NULL,
  "type" "PackagingMovementType" NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unitCost" INTEGER,
  "reason" TEXT,
  "actorId" TEXT,
  "requestId" TEXT,
  "orderId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PackagingMovement_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "PackagingSupplyRequest" (
  "id" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "status" "PackagingRequestStatus" NOT NULL DEFAULT 'DRAFT',
  "note" TEXT,
  "overCapReason" TEXT,
  "createdById" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3),
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PackagingSupplyRequest_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "PackagingSupplyItem" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "packagingId" TEXT NOT NULL,
  "requested" INTEGER NOT NULL,
  "approved" INTEGER,
  "dispatched" INTEGER NOT NULL DEFAULT 0,
  "received" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "PackagingSupplyItem_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "OrderPackagingLine" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "orderItemId" TEXT,
  "packagingId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unitPrice" INTEGER NOT NULL,
  "unitCost" INTEGER,
  "lineTotal" INTEGER NOT NULL,
  "owner" "PackagingOwner" NOT NULL,
  "mandatory" BOOLEAN NOT NULL DEFAULT true,
  "refundedQuantity" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderPackagingLine_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "PackagingTransaction" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "lineId" TEXT NOT NULL,
  "merchantId" TEXT NOT NULL,
  "type" "PackagingTransactionType" NOT NULL,
  "beneficiary" "PackagingOwner" NOT NULL,
  "amount" INTEGER NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PackagingTransaction_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PackagingProduct_ownerKey_sku_key" ON "PackagingProduct"("ownerKey", "sku");
CREATE INDEX IF NOT EXISTS "PackagingProduct_merchantId_idx" ON "PackagingProduct"("merchantId");
CREATE UNIQUE INDEX IF NOT EXISTS "PackagingRule_merchantId_scopeKey_packagingId_key" ON "PackagingRule"("merchantId", "scopeKey", "packagingId");
CREATE INDEX IF NOT EXISTS "PackagingRule_productId_idx" ON "PackagingRule"("productId");
CREATE INDEX IF NOT EXISTS "PackagingRule_packagingId_idx" ON "PackagingRule"("packagingId");
CREATE UNIQUE INDEX IF NOT EXISTS "PackagingStock_locationKey_packagingId_key" ON "PackagingStock"("locationKey", "packagingId");
CREATE INDEX IF NOT EXISTS "PackagingStock_merchantId_idx" ON "PackagingStock"("merchantId");
CREATE UNIQUE INDEX IF NOT EXISTS "PackagingMovement_idempotencyKey_key" ON "PackagingMovement"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "PackagingMovement_locationKey_packagingId_createdAt_idx" ON "PackagingMovement"("locationKey", "packagingId", "createdAt");
CREATE INDEX IF NOT EXISTS "PackagingMovement_orderId_idx" ON "PackagingMovement"("orderId");
CREATE INDEX IF NOT EXISTS "PackagingMovement_requestId_idx" ON "PackagingMovement"("requestId");
CREATE INDEX IF NOT EXISTS "PackagingSupplyRequest_merchantId_status_idx" ON "PackagingSupplyRequest"("merchantId", "status");
CREATE INDEX IF NOT EXISTS "PackagingSupplyRequest_status_createdAt_idx" ON "PackagingSupplyRequest"("status", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "PackagingSupplyItem_requestId_packagingId_key" ON "PackagingSupplyItem"("requestId", "packagingId");
CREATE INDEX IF NOT EXISTS "OrderPackagingLine_orderId_idx" ON "OrderPackagingLine"("orderId");
CREATE INDEX IF NOT EXISTS "OrderPackagingLine_packagingId_idx" ON "OrderPackagingLine"("packagingId");
CREATE UNIQUE INDEX IF NOT EXISTS "PackagingTransaction_idempotencyKey_key" ON "PackagingTransaction"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "PackagingTransaction_merchantId_createdAt_idx" ON "PackagingTransaction"("merchantId", "createdAt");
CREATE INDEX IF NOT EXISTS "PackagingTransaction_beneficiary_type_createdAt_idx" ON "PackagingTransaction"("beneficiary", "type", "createdAt");
CREATE INDEX IF NOT EXISTS "PackagingTransaction_orderId_idx" ON "PackagingTransaction"("orderId");
DO $$ BEGIN
  ALTER TABLE "PackagingProduct" ADD CONSTRAINT "PackagingProduct_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingRule" ADD CONSTRAINT "PackagingRule_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingRule" ADD CONSTRAINT "PackagingRule_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingRule" ADD CONSTRAINT "PackagingRule_packagingId_fkey" FOREIGN KEY ("packagingId") REFERENCES "PackagingProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingStock" ADD CONSTRAINT "PackagingStock_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingStock" ADD CONSTRAINT "PackagingStock_packagingId_fkey" FOREIGN KEY ("packagingId") REFERENCES "PackagingProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingMovement" ADD CONSTRAINT "PackagingMovement_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingMovement" ADD CONSTRAINT "PackagingMovement_packagingId_fkey" FOREIGN KEY ("packagingId") REFERENCES "PackagingProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingSupplyRequest" ADD CONSTRAINT "PackagingSupplyRequest_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingSupplyItem" ADD CONSTRAINT "PackagingSupplyItem_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "PackagingSupplyRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingSupplyItem" ADD CONSTRAINT "PackagingSupplyItem_packagingId_fkey" FOREIGN KEY ("packagingId") REFERENCES "PackagingProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "OrderPackagingLine" ADD CONSTRAINT "OrderPackagingLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "OrderPackagingLine" ADD CONSTRAINT "OrderPackagingLine_packagingId_fkey" FOREIGN KEY ("packagingId") REFERENCES "PackagingProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingTransaction" ADD CONSTRAINT "PackagingTransaction_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingTransaction" ADD CONSTRAINT "PackagingTransaction_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "OrderPackagingLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "PackagingTransaction" ADD CONSTRAINT "PackagingTransaction_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
