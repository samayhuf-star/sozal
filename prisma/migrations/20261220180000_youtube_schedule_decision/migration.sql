-- CreateEnum
CREATE TYPE "YouTubeDecision" AS ENUM ('PENDING', 'APPROVED', 'REMOVED');
-- CreateTable
CREATE TABLE "YouTubeScheduleDecision" (
    "id" TEXT NOT NULL,
    "slotKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "postId" TEXT,
    "decision" "YouTubeDecision" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "titleOverride" TEXT,
    "descriptionOverride" TEXT,
    "hashtagsOverride" TEXT,
    "thumbnailUrlOverride" TEXT,
    "publishAtOverride" TIMESTAMP(3),
    "previousScheduledAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "YouTubeScheduleDecision_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "YouTubeScheduleDecision_slotKey_key" ON "YouTubeScheduleDecision"("slotKey");
-- CreateIndex
CREATE INDEX "YouTubeScheduleDecision_postId_idx" ON "YouTubeScheduleDecision"("postId");
-- CreateIndex
CREATE INDEX "YouTubeScheduleDecision_decision_idx" ON "YouTubeScheduleDecision"("decision");
