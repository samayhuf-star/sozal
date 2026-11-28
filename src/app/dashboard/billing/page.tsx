import { BillingPanel } from "@/components/billing-panel";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { entitlementsFor } from "@/lib/entitlements";
import { stripeConfigured } from "@/lib/stripe";

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ checkout?: string }> }) {
  const user = await requireUser();
  const { current } = await resolveWorkspace(user.id);
  if (!current) return null;
  const params = await searchParams;
  const billing = current.workspace.billingAccount;
  const entitlements = entitlementsFor(billing, billing.owner?.email);
  const notice = params.checkout === "success"
    ? "Payment received. Your plan updates in a few seconds."
    : params.checkout === "cancel"
      ? "You left checkout. No charge was made."
      : undefined;

  return (
    <BillingPanel
      canBill={billing.ownerUserId === user.id}
      stripeReady={stripeConfigured()}
      planName={entitlements.planName}
      status={billing.status}
      notice={notice}
    />
  );
}
