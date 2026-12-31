-- Adds one column; nothing existing is changed.
ALTER TABLE "SocialAccount" ADD COLUMN IF NOT EXISTS "loginFailedReason" TEXT;
