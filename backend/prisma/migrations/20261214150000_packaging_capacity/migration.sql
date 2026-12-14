-- Packaging holding capacity per merchant + partial approval of supply requests. Additive only.
-- Rollback:
--   ALTER TABLE "PackagingSupplyRequestItem" DROP COLUMN "approvedQty";
--   ALTER TABLE "Merchant" DROP COLUMN "packagingMaxHold";
ALTER TABLE "Merchant" ADD COLUMN "packagingMaxHold" INTEGER;
ALTER TABLE "PackagingSupplyRequestItem" ADD COLUMN "approvedQty" INTEGER;
-- Requests approved before this change were approved in full.
UPDATE "PackagingSupplyRequestItem" i SET "approvedQty" = i."quantity"
  FROM "PackagingSupplyRequest" r WHERE r."id" = i."requestId" AND r."status" IN ('APPROVED','OUT_FOR_DELIVERY','RECEIVED','FULFILLED');
