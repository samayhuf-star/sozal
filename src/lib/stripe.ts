import "server-only";

import Stripe from "stripe";

import { env } from "@/lib/env";

let client: Stripe | null = null;

export function stripeConfigured() {
  return Boolean(env("STRIPE_SECRET_KEY"));
}

export function stripe() {
  const key = env("STRIPE_SECRET_KEY");
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set.");
  if (!client) client = new Stripe(key);
  return client;
}

export function mapStripeStatus(status: Stripe.Subscription.Status) {
  switch (status) {
    case "trialing":
      return "TRIALING" as const;
    case "active":
      return "ACTIVE" as const;
    case "past_due":
      return "PAST_DUE" as const;
    case "canceled":
    case "unpaid":
    case "incomplete_expired":
      return "CANCELED" as const;
    default:
      return "INCOMPLETE" as const;
  }
}
