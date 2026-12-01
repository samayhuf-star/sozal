import Link from "next/link";

import { AdminCreateBrandForm } from "@/components/admin-brand-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { prisma } from "@/lib/db";
import { isInternalBilling } from "@/lib/entitlements";
import { TIMEZONES } from "@/lib/time";

export default async function AdminWorkspacesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const query = (q ?? "").trim();
  const workspaces = await prisma.workspace.findMany({
    where: query
      ? {
          OR: [
            { name: { contains: query, mode: "insensitive" } },
            { slug: { contains: query, mode: "insensitive" } },
            { billingAccount: { owner: { email: { contains: query, mode: "insensitive" } } } },
          ],
        }
      : undefined,
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      billingAccount: { include: { owner: true } },
      _count: { select: { members: true, accounts: true, posts: true } },
    },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-normal tracking-[-0.03em]">Brands</h1>
      <AdminCreateBrandForm timezones={TIMEZONES} />
      <form className="flex max-w-md gap-2" action="/admin/workspaces">
        <Input name="q" defaultValue={query} placeholder="Search name, slug or owner email" />
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <ul className="divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
        {workspaces.map((workspace) => (
          <li key={workspace.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <span>
              <span className="font-medium">{workspace.name}</span>
              <span className="mt-1 block text-muted-foreground">
                {workspace.billingAccount.owner.email} · {isInternalBilling(workspace.billingAccount, workspace.billingAccount.owner.email) ? "internal (no limits)" : `${workspace.billingAccount.plan.toLowerCase()} · ${workspace.billingAccount.status.toLowerCase()}`} · {workspace._count.members} people · {workspace._count.accounts} accounts · {workspace._count.posts} posts
              </span>
            </span>
            <Button asChild size="sm" variant="outline">
              <Link href={`/admin/workspaces/${workspace.id}`}>Manage</Link>
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
