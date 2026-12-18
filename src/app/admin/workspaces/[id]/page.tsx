import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminBrandPanel } from "@/components/admin-brand-panel";
import { prisma } from "@/lib/db";
import { presentBilling } from "@/lib/entitlements";
import { TIMEZONES } from "@/lib/time";

export default async function AdminBrandPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const brand = await prisma.workspace.findUnique({
    where: { id },
    include: {
      billingAccount: { include: { owner: { select: { email: true } } } },
      members: { orderBy: { createdAt: "asc" }, include: { user: { select: { id: true, email: true, name: true } } } },
      accounts: { orderBy: { createdAt: "asc" }, select: { id: true, platform: true, username: true, health: true } },
      posts: {
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, title: true, caption: true, status: true, scheduledAt: true, postformePostId: true },
      },
    },
  });
  if (!brand) notFound();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/workspaces" className="text-sm text-muted-foreground">← All brands</Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em]">{brand.name}</h1>
        <p className="text-sm text-muted-foreground">{brand.id}</p>
      </div>
      <AdminBrandPanel
        timezones={TIMEZONES}
        brand={{
          id: brand.id,
          name: brand.name,
          slug: brand.slug,
          timezone: brand.timezone,
          hasLogo: Boolean(brand.logoUrl),
          ownerEmail: brand.billingAccount.owner.email,
          plan: presentBilling(brand.billingAccount.plan).plan,
          billingStatus: presentBilling(brand.billingAccount.plan).billingStatus,
          trialEndsAt: null,
          members: brand.members.map((m) => ({ userId: m.user.id, email: m.user.email, name: m.user.name, role: m.role })),
          accounts: brand.accounts,
          posts: brand.posts.map((p) => ({
            id: p.id,
            title: p.title,
            caption: p.caption,
            status: p.status,
            scheduledAt: p.scheduledAt?.toISOString() ?? null,
            hasRemote: Boolean(p.postformePostId),
          })),
        }}
      />
    </div>
  );
}
