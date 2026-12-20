-- Additive only: a new table for YouTube channels added by handle/link. No existing table or column is touched.
-- CreateTable
CREATE TABLE IF NOT EXISTS "YoutubePublicChannel" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "handle" TEXT,
    "title" TEXT NOT NULL,
    "avatarUrl" TEXT,
    "addedById" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "YoutubePublicChannel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "YoutubePublicChannel_workspaceId_channelId_key" ON "YoutubePublicChannel"("workspaceId", "channelId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "YoutubePublicChannel_workspaceId_idx" ON "YoutubePublicChannel"("workspaceId");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "YoutubePublicChannel" ADD CONSTRAINT "YoutubePublicChannel_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
