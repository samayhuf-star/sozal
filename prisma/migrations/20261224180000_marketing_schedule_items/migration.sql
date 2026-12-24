-- Local Content Marketing Schedule items and overrides (additive only).
CREATE TABLE "MarketingScheduleItem" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'local',
    "feedItemId" TEXT,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "date" TEXT,
    "platform" TEXT,
    "questionTitle" TEXT,
    "threadUrl" TEXT,
    "targetApp" TEXT,
    "ruleCheck" TEXT,
    "includeLink" BOOLEAN,
    "scheduledAt" TEXT,
    "status" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketingScheduleItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MarketingScheduleItem_feedItemId_key" ON "MarketingScheduleItem"("feedItemId");
CREATE INDEX "MarketingScheduleItem_kind_date_idx" ON "MarketingScheduleItem"("kind", "date");
