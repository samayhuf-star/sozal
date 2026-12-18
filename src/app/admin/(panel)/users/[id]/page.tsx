import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminUserDetailPanel } from "@/components/admin-user-detail-panel";
import { prisma } from "@/lib/db";
import { presentBilling } from "@/lib/entitlements";

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [user, brands] = await Promise.all([
    prisma.user.findUnique({
      where: { id },
      include: {
        billing: true,
        memberships: { include: { workspace: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } },
        _count: { select: { sessions: true } },
      },
    }),
    prisma.workspace.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!user) notFound();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/users" className="text-sm text-muted-foreground">← All users</Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em]">{user.name ?? user.email}</h1>
        <p className="text-sm text-muted-foreground">{user.email} · {user.id}{user.suspendedAt ? " · suspended" : ""}</p>
      </div>
      <AdminUserDetailPanel
        brands={brands}
        user={{
          id: user.id,
          email: user.email,
          name: user.name,
          platformRole: user.platformRole,
          plan: user.billing ? presentBilling(user.billing.plan).plan : null,
          billingStatus: user.billing ? presentBilling(user.billing.plan).billingStatus : null,
          trialEndsAt: null,
          suspended: Boolean(user.suspendedAt),
          sessions: user._count.sessions,
          memberships: user.memberships.map((m) => ({ brandId: m.workspace.id, brandName: m.workspace.name, role: m.role })),
        }}
      />
    </div>
  );
}
