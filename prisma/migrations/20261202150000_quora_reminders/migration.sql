-- Quora has no posting API, so Sozal emails a reminder at the scheduled time.
ALTER TYPE "SocialPlatform" ADD VALUE 'QUORA';
ALTER TYPE "TargetStatus" ADD VALUE 'REMINDED';
ALTER TABLE "PostTarget" ADD COLUMN "linkUrl" TEXT;
