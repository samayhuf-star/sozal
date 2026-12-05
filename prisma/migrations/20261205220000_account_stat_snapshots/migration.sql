-- CreateTable
CREATE TABLE "AccountStatSnapshot" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "socialAccountId" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "followers" INTEGER,
    "followersSource" TEXT,
    "postsRead" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER,
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "posts" JSONB,

    CONSTRAINT "AccountStatSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccountStatSnapshot_socialAccountId_capturedAt_idx" ON "AccountStatSnapshot"("socialAccountId", "capturedAt");

-- CreateIndex
CREATE INDEX "AccountStatSnapshot_workspaceId_capturedAt_idx" ON "AccountStatSnapshot"("workspaceId", "capturedAt");

-- AddForeignKey
ALTER TABLE "AccountStatSnapshot" ADD CONSTRAINT "AccountStatSnapshot_socialAccountId_fkey" FOREIGN KEY ("socialAccountId") REFERENCES "SocialAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
