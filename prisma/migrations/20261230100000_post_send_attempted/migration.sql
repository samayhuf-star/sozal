-- When the post was last handed to Post for Me. A post with a date here is looked up there before it is sent again.
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "sendAttemptedAt" TIMESTAMP(3);

-- Posts already sent or tried before this column existed must be looked up too, or Retry could post them twice.
-- scheduledAt first: Retry and "post now" set it just before sending, while publishedAt is when the result arrived. A post
-- may go out up to 2 minutes before its time, and a date later than the send would make the lookup miss it.
-- Left empty, so their first send works as usual: posts without a Post for Me id whose every open account failed with a
-- reason that is only written before sending, or when Post for Me turned the post down. Any other reason, or none, counts
-- as maybe sent. Only fills the new column.
UPDATE "Post" p SET "sendAttemptedAt" = COALESCE(p."scheduledAt" - INTERVAL '2 minutes', p."publishedAt", p."updatedAt")
WHERE p."sendAttemptedAt" IS NULL
  AND (p."postformePostId" IS NOT NULL OR p."status" IN ('PUBLISHING', 'PUBLISHED', 'PARTIAL', 'FAILED'))
  AND NOT (
    p."postformePostId" IS NULL
    AND p."status" IN ('FAILED', 'PARTIAL')
    AND NOT EXISTS (
      SELECT 1 FROM "PostTarget" t
      WHERE t."postId" = p."id"
        AND t."status" <> 'REMINDED'
        AND NOT (
          t."status" = 'FAILED'
          AND (
            COALESCE(t."failureReason", '') IN (
              'Waiting for Samay''s approval. Press Approve and send to approve it for YouTube.',
              'No connected accounts are left on this post.',
              'This account belongs to another brand now, so the post was not sent there. Pick one of this brand''s accounts.',
              'POSTFORME_API_KEY is not set.'
            )
            OR COALESCE(t."failureReason", '') LIKE 'No email to send the % reminder to.'
            OR COALESCE(t."failureReason", '') LIKE 'The % reminder email did not send. Retry to send it again.'
            OR (COALESCE(t."failureReason", '') ~ '^Post for Me 4[0-9][0-9]:' AND COALESCE(t."failureReason", '') NOT LIKE 'Post for Me 408:%')
          )
        )
    )
  );
