-- Internal (owner-run) billing accounts skip plan limits and trial expiry.
ALTER TABLE "BillingAccount" ADD COLUMN "internal" BOOLEAN NOT NULL DEFAULT false;
