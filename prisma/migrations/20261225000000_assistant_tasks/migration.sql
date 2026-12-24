-- Tasks the chat assistant keeps for each user. New table only; nothing existing changes.
CREATE TABLE IF NOT EXISTS "AssistantTask" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "result" TEXT,
    "batchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "AssistantTask_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AssistantTask_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AssistantTask_userId_status_createdAt_idx" ON "AssistantTask"("userId", "status", "createdAt");
