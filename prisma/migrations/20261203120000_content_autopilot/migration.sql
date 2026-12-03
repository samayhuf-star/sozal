-- Content Autopilot: batches of posts written and designed by Sozal.
CREATE TYPE "AutopilotStatus" AS ENUM ('QUEUED', 'PLANNING', 'RENDERING', 'READY', 'SCHEDULED', 'FAILED');

CREATE TABLE "AutopilotBatch" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "createdById" TEXT,
    "status" "AutopilotStatus" NOT NULL DEFAULT 'QUEUED',
    "settings" JSONB NOT NULL,
    "plan" JSONB,
    "total" INTEGER NOT NULL DEFAULT 0,
    "done" INTEGER NOT NULL DEFAULT 0,
    "estCents" INTEGER NOT NULL DEFAULT 0,
    "spentCents" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "log" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AutopilotBatch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AutopilotBatch_workspaceId_createdAt_idx" ON "AutopilotBatch"("workspaceId", "createdAt");
ALTER TABLE "AutopilotBatch" ADD CONSTRAINT "AutopilotBatch_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Post" ADD COLUMN "autopilotBatchId" TEXT;
CREATE INDEX "Post_autopilotBatchId_idx" ON "Post"("autopilotBatchId");
ALTER TABLE "Post" ADD CONSTRAINT "Post_autopilotBatchId_fkey" FOREIGN KEY ("autopilotBatchId") REFERENCES "AutopilotBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
