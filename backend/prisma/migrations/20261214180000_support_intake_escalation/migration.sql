-- Support chat contact details, topic, escalation and reply attribution. Additive only.
ALTER TABLE "SupportChat"
  ADD COLUMN "contactName" TEXT,
  ADD COLUMN "contactEmail" TEXT,
  ADD COLUMN "contactPhone" TEXT,
  ADD COLUMN "topic" TEXT,
  ADD COLUMN "escalatedAt" TIMESTAMP(3),
  ADD COLUMN "escalatedByName" TEXT,
  ADD COLUMN "escalationNote" TEXT;
ALTER TABLE "SupportMessage" ADD COLUMN "authorId" TEXT, ADD COLUMN "authorName" TEXT;
