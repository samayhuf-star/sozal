-- AlterTable (idempotent: prod already has this column from the live-only patch)
ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "autopilotAutoApprove" BOOLEAN NOT NULL DEFAULT false;
