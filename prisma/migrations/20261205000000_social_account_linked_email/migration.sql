ALTER TABLE "SocialAccount" ADD COLUMN "linkedEmail" TEXT;

-- Personal accounts connected with samay@live.in
UPDATE "SocialAccount" SET "linkedEmail" = 'samay@live.in'
WHERE "linkedEmail" IS NULL
  AND (lower("username") IN ('good_samay', 'samay_ron') OR lower("displayName") LIKE '%sunny samay vashisht%');

-- All other accounts were connected from the phone / Gmail login
UPDATE "SocialAccount" SET "linkedEmail" = 'samayhuf@gmail.com · 9953710111'
WHERE "linkedEmail" IS NULL;
