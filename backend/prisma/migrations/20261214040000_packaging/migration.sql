-- Merchant packaging system. Additive only; existing orders keep packagingFee = 0.
-- Rollback (in order):
--   DROP TABLE "OrderPackagingLine","PackagingStockMovement","PackagingSupplyRequestItem","PackagingSupplyRequest","MerchantPackagingStock","PackagingRule","PackagingProduct";
--   ALTER TABLE "Order" DROP COLUMN "packagingFee"; ALTER TABLE "Merchant" DROP COLUMN "merchantType";
--   DROP TYPE "PackagingRevenueOwner","PackagingCategory","MerchantType";
CREATE TYPE "MerchantType" AS ENUM ('RESTAURANT', 'RETAIL_STORE');
CREATE TYPE "PackagingCategory" AS ENUM ('FOOD_CONTAINER','TAKEAWAY_BOWL','PAPER_BAG','PLASTIC_BAG','CUP_BEVERAGE','CUTLERY','FOOD_WRAPPING','ACCESSORY');
CREATE TYPE "PackagingRevenueOwner" AS ENUM ('ZANA','MERCHANT');

ALTER TABLE "Merchant" ADD COLUMN "merchantType" "MerchantType" NOT NULL DEFAULT 'RESTAURANT';
-- Existing food shops are restaurants; everything else supplies its own packaging.
UPDATE "Merchant" SET "merchantType" = 'RETAIL_STORE' WHERE "category" <> 'FOOD';
ALTER TABLE "Order" ADD COLUMN "packagingFee" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "PackagingProduct" (
  "id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "description" TEXT, "category" "PackagingCategory" NOT NULL,
  "imageUrl" TEXT, "unitPrice" INTEGER NOT NULL, "unitCost" INTEGER NOT NULL DEFAULT 0, "stock" INTEGER NOT NULL DEFAULT 0,
  "minSupplyQty" INTEGER NOT NULL DEFAULT 1, "active" BOOLEAN NOT NULL DEFAULT true, "restaurantEligible" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "PackagingRule" (
  "id" TEXT PRIMARY KEY, "merchantId" TEXT NOT NULL REFERENCES "Merchant"("id"), "scope" TEXT NOT NULL,
  "productId" TEXT REFERENCES "Product"("id"), "packagingProductId" TEXT REFERENCES "PackagingProduct"("id"),
  "customName" TEXT, "customUnitPrice" INTEGER, "quantityPer" INTEGER NOT NULL DEFAULT 1, "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "PackagingRule_merchantId_enabled_idx" ON "PackagingRule"("merchantId","enabled");
CREATE TABLE "MerchantPackagingStock" (
  "id" TEXT PRIMARY KEY, "merchantId" TEXT NOT NULL REFERENCES "Merchant"("id"),
  "packagingProductId" TEXT NOT NULL REFERENCES "PackagingProduct"("id"), "quantity" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "MerchantPackagingStock_merchantId_packagingProductId_key" ON "MerchantPackagingStock"("merchantId","packagingProductId");
CREATE TABLE "PackagingSupplyRequest" (
  "id" TEXT PRIMARY KEY, "merchantId" TEXT NOT NULL REFERENCES "Merchant"("id"), "status" TEXT NOT NULL DEFAULT 'PENDING',
  "note" TEXT, "adminNote" TEXT, "decidedById" TEXT, "decidedAt" TIMESTAMP(3), "fulfilledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PackagingSupplyRequest_merchantId_status_idx" ON "PackagingSupplyRequest"("merchantId","status");
CREATE INDEX "PackagingSupplyRequest_status_createdAt_idx" ON "PackagingSupplyRequest"("status","createdAt");
CREATE TABLE "PackagingSupplyRequestItem" (
  "id" TEXT PRIMARY KEY, "requestId" TEXT NOT NULL REFERENCES "PackagingSupplyRequest"("id") ON DELETE CASCADE,
  "packagingProductId" TEXT NOT NULL REFERENCES "PackagingProduct"("id"), "quantity" INTEGER NOT NULL
);
CREATE TABLE "PackagingStockMovement" (
  "id" TEXT PRIMARY KEY, "packagingProductId" TEXT NOT NULL REFERENCES "PackagingProduct"("id"), "merchantId" TEXT,
  "delta" INTEGER NOT NULL, "unitCost" INTEGER, "reason" TEXT NOT NULL, "refId" TEXT, "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PackagingStockMovement_packagingProductId_createdAt_idx" ON "PackagingStockMovement"("packagingProductId","createdAt");
CREATE TABLE "OrderPackagingLine" (
  "id" TEXT PRIMARY KEY, "orderId" TEXT NOT NULL REFERENCES "Order"("id"), "sourceKey" TEXT NOT NULL, "scope" TEXT NOT NULL,
  "menuProductId" TEXT, "menuProductName" TEXT, "packagingProductId" TEXT, "name" TEXT NOT NULL, "category" TEXT,
  "quantity" INTEGER NOT NULL, "unitPrice" INTEGER NOT NULL, "lineTotal" INTEGER NOT NULL, "unitCost" INTEGER NOT NULL DEFAULT 0,
  "revenueOwner" "PackagingRevenueOwner" NOT NULL, "refundedAmount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "OrderPackagingLine_orderId_sourceKey_key" ON "OrderPackagingLine"("orderId","sourceKey");
CREATE INDEX "OrderPackagingLine_orderId_idx" ON "OrderPackagingLine"("orderId");
