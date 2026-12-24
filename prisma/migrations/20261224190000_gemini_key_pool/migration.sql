-- Gemini API key pool with per-key usage tracking (additive only).
CREATE TABLE "GeminiKey" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "apiKey" TEXT NOT NULL,
    "keyMask" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "dailyLimit" INTEGER NOT NULL DEFAULT 1500,
    "usageDate" TEXT NOT NULL DEFAULT '',
    "requestsToday" INTEGER NOT NULL DEFAULT 0,
    "tokensToday" INTEGER NOT NULL DEFAULT 0,
    "errorsToday" INTEGER NOT NULL DEFAULT 0,
    "exhaustedAt" TIMESTAMP(3),
    "exhaustedUntil" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GeminiKey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GeminiKey_apiKey_key" ON "GeminiKey"("apiKey");
CREATE INDEX "GeminiKey_position_idx" ON "GeminiKey"("position");
