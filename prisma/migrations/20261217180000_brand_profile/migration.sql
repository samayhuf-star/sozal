-- Brand profile for Content Autopilot. Additive only: every column is nullable or has a default,
-- IF NOT EXISTS keeps it safe to re-run. No data is changed and no column is dropped or altered.
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "brandType" TEXT;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "primaryUrl" TEXT;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "appStoreUrl" TEXT;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "playStoreUrl" TEXT;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "youtubeChannelUrl" TEXT;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "mainVideoUrl" TEXT;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "courseUrl" TEXT;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "bookingUrl" TEXT;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "brandHashtags" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "tagline" TEXT;
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "valueProps" TEXT;
