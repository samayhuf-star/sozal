-- KS-14: optional password hash for admin email + password sign-in (additive, nullable).
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "passwordHash" TEXT;
