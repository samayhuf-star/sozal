CREATE TABLE "ClipJob" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "createdById" TEXT,
    "title" TEXT,
    "sourceUrl" TEXT NOT NULL,
    "engineJobId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "targetClips" INTEGER NOT NULL DEFAULT 5,
    "minSeconds" INTEGER NOT NULL DEFAULT 20,
    "maxSeconds" INTEGER NOT NULL DEFAULT 60,
    "captions" BOOLEAN NOT NULL DEFAULT true,
    "logTail" TEXT,
    "result" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ClipJob_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ClipJob_workspaceId_createdAt_idx" ON "ClipJob"("workspaceId", "createdAt");
ALTER TABLE "ClipJob" ADD CONSTRAINT "ClipJob_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
