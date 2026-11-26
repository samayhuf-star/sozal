import "server-only";

import type { BillingAccount, PlanTier } from "@prisma/client";

import { HARD_ACCOUNT_CAP, PLANS, type PlanId } from "@/lib/pricing";

/** Trial and other unpaid preview accounts get one extra brand above Individual (plan doc is 1). */
export const PREVIEW_EXTRA_BRANDS = 1;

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

function isPreviewBilling(billing: Pick<BillingAccount, "plan" | "status" | "trialEndsAt">) {
  const open = !billing.trialEndsAt || billing.trialEndsAt > new Date();
  return open && (billing.plan === "TRIAL" || billing.status === "TRIALING");
}

export function brandLimitFor(billing: Pick<BillingAccount, "plan" | "status" | "trialEndsAt">) {
  const key = planKey(billing.plan);
  const paidLimit = PLANS[key].workspaces;
  if (isPreviewBilling(billing) && (billing.plan === "TRIAL" || billing.plan === "INDIVIDUAL")) {
    return paidLimit + PREVIEW_EXTRA_BRANDS;
  }
  return paidLimit;
}

export function entitlementsFor(billing: Pick<BillingAccount, "plan" | "status" | "trialEndsAt">): Entitlements {
  const trial = billing.status === "TRIALING" && !!billing.trialEndsAt && billing.trialEndsAt > new Date();
  const paid = billing.status === "ACTIVE" || billing.status === "PAST_DUE";
  const key = planKey(billing.plan);
  const plan = PLANS[key];
  const preview = isPreviewBilling(billing);
  const workspaces = brandLimitFor(billing);
  return {
    active: trial || paid,
    trial,
    planId: billing.plan,
    planName: preview && billing.plan === "TRIAL" ? "Trial" : plan.name,
    workspaces,
    accountsPerWorkspace: Math.min(HARD_ACCOUNT_CAP, plan.accountsPerWorkspace),
    monthlyPosts: plan.monthlyPosts,
    videoStorageBytes: plan.videoStorageBytes,
    trialEndsAt: billing.trialEndsAt,
  };
}

export function brandLimitMessage(entitlements: Entitlements) {
  if (entitlements.trial || entitlements.planId === "TRIAL") {
    return `The free preview includes ${entitlements.workspaces} brands. Upgrade to Agency for 3, or Enterprise for 10.`;
  }
  const plural = entitlements.workspaces === 1 ? "" : "s";
  return `Your ${entitlements.planName} plan includes ${entitlements.workspaces} brand${plural}. Upgrade to add more.`;
}
