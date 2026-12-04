import { AdminUsersPanel } from "@/components/admin-users-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { prisma } from "@/lib/db";
import { isInternalBilling } from "@/lib/entitlements";

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const query = (q ?? "").trim();
  const users = await prisma.user.findMany({
    where: query
      ? { OR: [{ email: { contains: query, mode: "insensitive" } }, { name: { contains: query, mode: "insensitive" } }] }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { billing: true, _count: { select: { memberships: true } } },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-normal tracking-[-0.03em]">Users</h1>
      <form className="flex max-w-md gap-2" action="/admin/users">
        <Input name="q" defaultValue={query} placeholder="Search email or name" />
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <AdminUsersPanel
        users={users.map((user) => ({
          id: user.id,
          email: user.email,
          name: user.name,
          platformRole: user.platformRole,
          plan: user.billing?.plan ?? null,
          billingStatus: user.billing?.status ?? null,
          internal: isInternalBilling(user.billing ?? { plan: "TRIAL", status: "TRIALING", trialEndsAt: null }, user.email),
          brands: user._count.memberships,
          suspended: Boolean(user.suspendedAt),
        }))}
      />
    </div>
  );
}
