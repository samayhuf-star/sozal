-- Persistent dismiss for the "posts failed to publish" banner and its Review panel.
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "failureDismissedAt" TIMESTAMP(3);
