-- In-house access: billing never expires. Stripe customer, subscription, price,
-- interval, currency, and amount columns are left as they are.
ALTER TABLE "BillingAccount" ALTER COLUMN "plan" SET DEFAULT 'ENTERPRISE';
ALTER TABLE "BillingAccount" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';

UPDATE "BillingAccount"
SET
  "status" = 'ACTIVE',
  "trialEndsAt" = NULL,
  "plan" = CASE
    WHEN "plan" = 'TRIAL' THEN 'ENTERPRISE'::"PlanTier"
    ELSE "plan"
  END;
