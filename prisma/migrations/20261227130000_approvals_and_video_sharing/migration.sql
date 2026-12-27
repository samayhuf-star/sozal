-- Adds columns and one table; nothing existing is removed.
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3), ADD COLUMN IF NOT EXISTS "approvedById" TEXT;
ALTER TABLE "SocialAccount" ADD COLUMN IF NOT EXISTS "loginFailedAt" TIMESTAMP(3);
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "shareVideosChannelId" TEXT, ADD COLUMN IF NOT EXISTS "shareVideosSince" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "YoutubeShare" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "postId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "YoutubeShare_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "YoutubeShare_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "YoutubeShare_workspaceId_videoId_key" ON "YoutubeShare"("workspaceId", "videoId");

-- Approvals already given were only written to the audit log. Show them on posts still waiting to go out.
-- A post dismissed after it was approved is left alone.
UPDATE "Post" p SET "approvedAt" = a."at", "approvedById" = a."actorId"
FROM (
  SELECT DISTINCT ON ("entityId") "entityId", "createdAt" AS "at", "actorId"
  FROM "AuditLog" WHERE "action" = 'post.approve' ORDER BY "entityId", "createdAt" DESC
) a
WHERE a."entityId" = p."id" AND p."status" = 'SCHEDULED' AND p."dismissedAt" IS NULL AND p."approvedAt" IS NULL;

-- Accounts whose latest posts were refused because the login is no longer valid.
UPDATE "SocialAccount" s SET "loginFailedAt" = f."at"
FROM (
  SELECT t."socialAccountId" AS "id", MAX(p."updatedAt") AS "at"
  FROM "PostTarget" t JOIN "Post" p ON p."id" = t."postId"
  WHERE t."status" = 'FAILED' AND t."failureReason" ILIKE 'Account needs to be reconnected%' GROUP BY 1
) f
WHERE f."id" = s."id" AND s."health" <> 'DISCONNECTED' AND NOT EXISTS (
  SELECT 1 FROM "PostTarget" t2 JOIN "Post" p2 ON p2."id" = t2."postId"
  WHERE t2."socialAccountId" = s."id" AND t2."status" = 'PUBLISHED' AND p2."publishedAt" > f."at"
);
