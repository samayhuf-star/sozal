/**
 * Single source of truth for plans, caps, and public prices.
 * Yearly amounts are 10× the monthly price (two months included).
 * Amounts are in the smallest currency unit (cents / paise).
 */

export const TRIAL_DAYS = 7;
export const HARD_ACCOUNT_CAP = 10;

export type PlanId = "individual" | "agency" | "enterprise";
export type CurrencyCode = "usd" | "inr";
export type IntervalId = "month" | "year";

export interface PricePoint {
  amountCents: number;
  label: string;
  env: string;
}

export interface PlanDefinition {
  id: PlanId;
  name: string;
  description: string;
  highlight: boolean;
  workspaces: number;
  accountsPerWorkspace: number;
  monthlyPosts: number;
  videoStorageBytes: number;
  prices: Record<CurrencyCode, Record<IntervalId, PricePoint>>;
}

const GB = 1024 * 1024 * 1024;

export const PLANS: Record<PlanId, PlanDefinition> = {
  individual: {
    id: "individual",
    name: "Individual",
    description: "For the brand you run yourself.",
    highlight: false,
    workspaces: 1,
    accountsPerWorkspace: 10,
    monthlyPosts: 50,
    videoStorageBytes: 2 * GB,
    prices: {
      usd: {
        month: { amountCents: 900, label: "$9", env: "STRIPE_PRICE_INDIVIDUAL_USD" },
        year: { amountCents: 9000, label: "$90", env: "STRIPE_PRICE_INDIVIDUAL_USD_YEARLY" },
      },
      inr: {
        month: { amountCents: 79900, label: "₹799", env: "STRIPE_PRICE_INDIVIDUAL_INR" },
        year: { amountCents: 799000, label: "₹7,990", env: "STRIPE_PRICE_INDIVIDUAL_INR_YEARLY" },
      },
    },
  },
  agency: {
    id: "agency",
    name: "Agency",
    description: "Three brands. Still one bill.",
    highlight: true,
    workspaces: 3,
    accountsPerWorkspace: 10,
    monthlyPosts: 300,
    videoStorageBytes: 20 * GB,
    prices: {
      usd: {
        month: { amountCents: 2400, label: "$24", env: "STRIPE_PRICE_AGENCY_USD" },
        year: { amountCents: 24000, label: "$240", env: "STRIPE_PRICE_AGENCY_USD_YEARLY" },
      },
      inr: {
        month: { amountCents: 199900, label: "₹1,999", env: "STRIPE_PRICE_AGENCY_INR" },
        year: { amountCents: 1999000, label: "₹19,990", env: "STRIPE_PRICE_AGENCY_INR_YEARLY" },
      },
    },
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    description: "Ten brands, without the pile-up.",
    highlight: false,
    workspaces: 10,
    accountsPerWorkspace: 10,
    monthlyPosts: 2000,
    videoStorageBytes: 100 * GB,
    prices: {
      usd: {
        month: { amountCents: 9900, label: "$99", env: "STRIPE_PRICE_ENTERPRISE_USD" },
        year: { amountCents: 99000, label: "$990", env: "STRIPE_PRICE_ENTERPRISE_USD_YEARLY" },
      },
      inr: {
        month: { amountCents: 849900, label: "₹8,499", env: "STRIPE_PRICE_ENTERPRISE_INR" },
        year: { amountCents: 8499000, label: "₹84,990", env: "STRIPE_PRICE_ENTERPRISE_INR_YEARLY" },
      },
    },
  },
};

export const PLAN_LIST = [PLANS.individual, PLANS.agency, PLANS.enterprise];

export function priceFor(planId: PlanId, currency: CurrencyCode, interval: IntervalId) {
  return PLANS[planId].prices[currency][interval];
}

export function stripePriceId(planId: PlanId, currency: CurrencyCode, interval: IntervalId) {
  const point = priceFor(planId, currency, interval);
  const value = process.env[point.env]?.trim();
  return value || undefined;
}

export function planFromStripePrice(priceId: string): { planId: PlanId; currency: CurrencyCode; interval: IntervalId } | null {
  for (const plan of PLAN_LIST) {
    for (const currency of ["usd", "inr"] as const) {
      for (const interval of ["month", "year"] as const) {
        if (process.env[plan.prices[currency][interval].env]?.trim() === priceId) {
          return { planId: plan.id, currency, interval };
        }
      }
    }
  }
  return null;
}

export function formatStorage(bytes: number) {
  if (bytes >= GB) {
    const gb = bytes / GB;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  }
  if (bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  return `${Math.max(1, Math.round(mb))} MB`;
}

export function monthlyEquivalent(amountCents: number, interval: IntervalId) {
  return interval === "year" ? Math.round(amountCents / 12) : amountCents;
}

export function formatMoney(amountCents: number, currency: CurrencyCode) {
  return new Intl.NumberFormat(currency === "inr" ? "en-IN" : "en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: amountCents % 100 === 0 ? 0 : 2,
  }).format(amountCents / 100);
}

export const UNLIMITED = Number.POSITIVE_INFINITY;

export function isUnlimited(value: number) {
  return !Number.isFinite(value);
}

export function formatLimit(value: number) {
  return Number.isFinite(value) ? String(value) : "Unlimited";
}

