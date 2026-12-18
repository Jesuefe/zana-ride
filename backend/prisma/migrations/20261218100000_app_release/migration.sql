CREATE TABLE IF NOT EXISTS "AppRelease" (
  "id" TEXT NOT NULL,
  "app" TEXT NOT NULL,
  "versionName" TEXT NOT NULL,
  "versionCode" INTEGER NOT NULL,
  "fileName" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "notes" TEXT,
  "mandatory" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AppRelease_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "AppRelease_app_versionCode_key" ON "AppRelease"("app", "versionCode");
CREATE INDEX IF NOT EXISTS "AppRelease_app_active_idx" ON "AppRelease"("app", "active");
