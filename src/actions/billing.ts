"use server";

import { redirect } from "next/navigation";

import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { appUrl } from "@/lib/env";
import { type CurrencyCode, type IntervalId, type PlanId, stripePriceId } from "@/lib/pricing";
import { stripe, stripeConfigured } from "@/lib/stripe";

export async function startCheckout(planId: PlanId, currency: CurrencyCode, interval: IntervalId) {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return { ok: false as const, error: "Create a brand before choosing a plan." };
  if (current.role !== "OWNER" && current.workspace.billingAccount.ownerUserId !== user.id) {
    return { ok: false as const, error: "Only the workspace owner can change billing." };
  }
  if (current.workspace.billingAccount.ownerUserId !== user.id) {
    return { ok: false as const, error: "Billing for this brand belongs to its owner." };
  }
  if (!stripeConfigured()) {
    return { ok: false as const, error: "Card checkout is not open on this workspace yet." };
  }
  const price = stripePriceId(planId, currency, interval);
  if (!price) {
    return { ok: false as const, error: "That price is not available for checkout yet." };
  }

  const billing = current.workspace.billingAccount;
  const client = stripe();
  let customerId = billing.stripeCustomerId;
  if (!customerId) {
    const customer = await client.customers.create({
      email: user.email,
      name: user.name ?? undefined,
      metadata: { billingAccountId: billing.id },
    });
    customerId = customer.id;
    await prisma.billingAccount.update({ where: { id: billing.id }, data: { stripeCustomerId: customerId } });
  }

  const trialEnd = billing.trialEndsAt?.getTime() ?? 0;
  const trialStillLong = !billing.stripeSubscriptionId && trialEnd > Date.now() + 49 * 60 * 60 * 1000;

  const session = await client.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price, quantity: 1 }],
    success_url: `${appUrl()}/dashboard/billing?checkout=success`,
    cancel_url: `${appUrl()}/dashboard/billing?checkout=cancel`,
    allow_promotion_codes: true,
    metadata: { billingAccountId: billing.id, planId, currency, interval },
    subscription_data: {
      metadata: { billingAccountId: billing.id },
      trial_end: trialStillLong ? Math.floor(trialEnd / 1000) : undefined,
    },
  });

  if (!session.url) return { ok: false as const, error: "Stripe did not return a checkout URL." };
  redirect(session.url);
}

export async function openBillingPortal() {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current || current.workspace.billingAccount.ownerUserId !== user.id) {
    return { ok: false as const, error: "Only the workspace owner can open the billing portal." };
  }
  if (!stripeConfigured()) return { ok: false as const, error: "Billing management is not open on this workspace yet." };
  const customer = current.workspace.billingAccount.stripeCustomerId;
  if (!customer) return { ok: false as const, error: "Subscribe first, then you can manage the subscription." };
  try {
    const session = await stripe().billingPortal.sessions.create({
      customer,
      return_url: `${appUrl()}/dashboard/billing`,
    });
    redirect(session.url);
  } catch (error) {
    const message = error instanceof Error && !/stripe|secret|key/i.test(error.message) ? error.message : "Could not open billing just now.";
    return { ok: false as const, error: message };
  }
}
