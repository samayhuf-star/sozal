import "server-only";

import type { BillingAccount, PlanTier } from "@prisma/client";

import { HARD_ACCOUNT_CAP, PLANS, type PlanId } from "@/lib/pricing";

export interface Entitlements {
  active: boolean;
  trial: boolean;
  planId: PlanTier;
  planName: string;
  workspaces: number;
  accountsPerWorkspace: number;
  monthlyPosts: number;
  videoStorageBytes: number;
  trialEndsAt: Date | null;
}

function planKey(plan: PlanTier): PlanId {
  if (plan === "AGENCY") return "agency";
  if (plan === "ENTERPRISE") return "enterprise";
  return "individual";
}

export function entitlementsFor(billing: Pick<BillingAccount, "plan" | "status" | "trialEndsAt">): Entitlements {
  const trial = billing.status === "TRIALING" && !!billing.trialEndsAt && billing.trialEndsAt > new Date();
  const paid = billing.status === "ACTIVE" || billing.status === "PAST_DUE";
  const key = planKey(billing.plan);
  const plan = PLANS[key];
  return {
    active: trial || paid,
    trial,
    planId: billing.plan,
    planName: trial && billing.plan === "TRIAL" ? "Trial" : plan.name,
    workspaces: trial && billing.plan === "TRIAL" ? 1 : plan.workspaces,
    accountsPerWorkspace: Math.min(HARD_ACCOUNT_CAP, plan.accountsPerWorkspace),
    monthlyPosts: plan.monthlyPosts,
    videoStorageBytes: plan.videoStorageBytes,
    trialEndsAt: billing.trialEndsAt,
  };
}
