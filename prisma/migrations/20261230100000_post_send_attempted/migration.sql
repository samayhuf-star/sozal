-- When the post was last handed to Post for Me. A post with a date here is looked up there before it is sent again.
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "sendAttemptedAt" TIMESTAMP(3);

-- Posts already sent or tried before this column existed must be looked up too, or Retry could post them twice.
-- scheduledAt first: Retry and "post now" set it just before sending, while publishedAt is when the result arrived, and a
-- date later than the send makes the lookup miss it and hold the post. Only fills the new column.
UPDATE "Post" SET "sendAttemptedAt" = COALESCE("scheduledAt", "publishedAt", "updatedAt")
WHERE "sendAttemptedAt" IS NULL AND ("postformePostId" IS NOT NULL OR "status" IN ('PUBLISHING', 'PUBLISHED', 'PARTIAL', 'FAILED'));
