import { NextResponse } from "next/server";
import type Stripe from "stripe";

import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { planFromStripePrice, type CurrencyCode, type IntervalId, type PlanId } from "@/lib/pricing";
import { mapStripeStatus, stripe, stripeConfigured } from "@/lib/stripe";
import { withApi } from "@/lib/api-error";

export const POST = withApi(async (request: Request) => {
  if (!stripeConfigured() || !env("STRIPE_WEBHOOK_SECRET")) {
    return NextResponse.json({ error: "Stripe webhooks are not configured." }, { status: 501 });
  }

  const body = await request.text();
  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(body, signature, env("STRIPE_WEBHOOK_SECRET")!);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.subscription && session.metadata?.billingAccountId) {
      const subscription = await stripe().subscriptions.retrieve(String(session.subscription));
      await syncSubscription(session.metadata.billingAccountId, subscription);
    }
  }

  if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const subscription = event.data.object as Stripe.Subscription;
    const billingAccountId = subscription.metadata.billingAccountId;
    const account = billingAccountId
      ? await prisma.billingAccount.findUnique({ where: { id: billingAccountId } })
      : await prisma.billingAccount.findUnique({ where: { stripeSubscriptionId: subscription.id } });
    if (account) await syncSubscription(account.id, subscription);
  }

  return NextResponse.json({ received: true });
});

async function syncSubscription(billingAccountId: string, subscription: Stripe.Subscription) {
  const price = subscription.items.data[0]?.price;
  const mapped = price?.id ? planFromStripePrice(price.id) : null;
  const plan = (mapped?.planId.toUpperCase() ?? "INDIVIDUAL") as Uppercase<PlanId>;
  const currency = (mapped?.currency ?? price?.currency ?? "usd") as CurrencyCode;
  const interval = (mapped?.interval ?? (price?.recurring?.interval === "year" ? "year" : "month")) as IntervalId;
  const amount = price?.unit_amount ?? 0;
  await prisma.billingAccount.update({
    where: { id: billingAccountId },
    data: {
      stripeSubscriptionId: subscription.id,
      stripePriceId: price?.id,
      plan: plan as "INDIVIDUAL" | "AGENCY" | "ENTERPRISE",
      status: mapStripeStatus(subscription.status),
      interval: interval === "year" ? "YEAR" : "MONTH",
      currency,
      amountCents: amount,
      trialEndsAt: subscription.trial_end ? new Date(subscription.trial_end * 1000) : null,
      currentPeriodEnd: currentPeriodEnd(subscription),
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
    },
  });
}

function currentPeriodEnd(subscription: Stripe.Subscription) {
  const item = subscription.items.data[0] as { current_period_end?: number } | undefined;
  const stamp = item?.current_period_end;
  return stamp ? new Date(stamp * 1000) : null;
}
