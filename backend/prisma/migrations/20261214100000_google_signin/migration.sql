-- Sign in with Google. Additive.
-- Rollback: DROP INDEX "User_googleId_key"; ALTER TABLE "User" DROP COLUMN "googleId";
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "googleId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_googleId_key" ON "User"("googleId");
