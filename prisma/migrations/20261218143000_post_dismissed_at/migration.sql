ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "dismissedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Post_workspaceId_dismissedAt_idx" ON "Post"("workspaceId", "dismissedAt");
