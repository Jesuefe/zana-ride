-- Removes packaging release 1. DELETES all packaging data.
DROP TABLE IF EXISTS "PackagingTransaction";
DROP TABLE IF EXISTS "OrderPackagingLine";
DROP TABLE IF EXISTS "PackagingSupplyItem";
DROP TABLE IF EXISTS "PackagingSupplyRequest";
DROP TABLE IF EXISTS "PackagingMovement";
DROP TABLE IF EXISTS "PackagingStock";
DROP TABLE IF EXISTS "PackagingRule";
DROP TABLE IF EXISTS "PackagingProduct";
ALTER TABLE "Merchant" DROP COLUMN IF EXISTS "businessType", DROP COLUMN IF EXISTS "businessTypeConfirmedAt", DROP COLUMN IF EXISTS "businessTypeConfirmedById";
DROP TYPE IF EXISTS "PackagingTransactionType";
DROP TYPE IF EXISTS "PackagingOwner";
DROP TYPE IF EXISTS "PackagingRequestStatus";
DROP TYPE IF EXISTS "PackagingMovementType";
DROP TYPE IF EXISTS "BusinessType";
