import "server-only";

import type { BillingAccount, PlanTier } from "@prisma/client";

import { prisma } from "@/lib/db";
import { UNLIMITED } from "@/lib/pricing";

/**
 * In-house access. Sozal is not sold as a trial: every user, brand, and workspace
 * is on the internal plan. Stored billing rows never gate posting, scheduling,
 * account connections, brand creation, uploads, or the API.
 */
export const INTERNAL_BILLING = {
  plan: "ENTERPRISE" as const satisfies PlanTier,
  status: "ACTIVE" as const,
  trialEndsAt: null,
};

export interface Entitlements {
  active: boolean;
  trial: boolean;
  unlimited: boolean;
  planId: PlanTier;
  planName: string;
  workspaces: number;
  accountsPerWorkspace: number;
  monthlyPosts: number;
  videoStorageBytes: number;
  trialEndsAt: Date | null;
}

export function internalEntitlements(): Entitlements {
  return {
    active: true,
    trial: false,
    unlimited: true,
    planId: INTERNAL_BILLING.plan,
    planName: "Internal",
    workspaces: UNLIMITED,
    accountsPerWorkspace: UNLIMITED,
    monthlyPosts: UNLIMITED,
    videoStorageBytes: UNLIMITED,
    trialEndsAt: null,
  };
}

export function brandLimitFor(
  billing?: Pick<BillingAccount, "plan" | "status" | "trialEndsAt"> | null,
  ownerEmail?: string | null,
) {
  void billing;
  void ownerEmail;
  return UNLIMITED;
}

export function entitlementsFor(
  billing?: Pick<BillingAccount, "plan" | "status" | "trialEndsAt"> | null,
  ownerEmail?: string | null,
): Entitlements {
  void billing;
  void ownerEmail;
  return internalEntitlements();
}

export function brandLimitMessage(entitlements?: Entitlements) {
  void entitlements;
  return "There is no brand limit on this account.";
}

/** Plan name safe to return from the API. A stored trial is reported as the internal plan. */
export function presentPlan(plan: string | null | undefined) {
  if (!plan || plan === "TRIAL") return INTERNAL_BILLING.plan;
  return plan;
}

/**
 * Billing fields kept on API payloads for compatibility.
 * They never describe a trial, a past end date, or an inactive subscription.
 */
export function presentBilling(plan: string | null | undefined) {
  return {
    plan: presentPlan(plan),
    status: INTERNAL_BILLING.status,
    billingStatus: INTERNAL_BILLING.status,
    trialEndsAt: null as null,
  };
}

/** Idempotent. Clears trial expiry and inactive status without touching Stripe ids or amounts. */
export async function ensureInternalBilling() {
  await prisma.billingAccount.updateMany({
    where: {
      OR: [{ status: { not: "ACTIVE" } }, { trialEndsAt: { not: null } }, { plan: "TRIAL" }],
    },
    data: { status: "ACTIVE", trialEndsAt: null },
  });
  await prisma.billingAccount.updateMany({
    where: { plan: "TRIAL" },
    data: { plan: "ENTERPRISE", status: "ACTIVE", trialEndsAt: null },
  });
}
