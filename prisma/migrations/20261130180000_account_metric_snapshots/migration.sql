-- CreateTable
CREATE TABLE "AccountMetricSnapshot" (
    "id" TEXT NOT NULL,
    "socialAccountId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "followers" INTEGER,
    "following" INTEGER,
    "postsCount" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountMetricSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountMetricSnapshot_socialAccountId_day_key" ON "AccountMetricSnapshot"("socialAccountId", "day");

-- CreateIndex
CREATE INDEX "AccountMetricSnapshot_day_idx" ON "AccountMetricSnapshot"("day");

-- AddForeignKey
ALTER TABLE "AccountMetricSnapshot" ADD CONSTRAINT "AccountMetricSnapshot_socialAccountId_fkey" FOREIGN KEY ("socialAccountId") REFERENCES "SocialAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
