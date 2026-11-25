import { prisma } from "@/lib/db";

export default async function AdminWorkspacesPage() {
  const workspaces = await prisma.workspace.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      billingAccount: { include: { owner: true } },
      _count: { select: { members: true, accounts: true, posts: true } },
    },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-normal tracking-[-0.03em]">Workspaces</h1>
      <ul className="divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
        {workspaces.map((workspace) => (
          <li key={workspace.id} className="px-4 py-3 text-sm">
            <p className="font-medium">{workspace.name}</p>
            <p className="mt-1 text-muted-foreground">
              {workspace.billingAccount.owner.email} · {workspace.billingAccount.plan.toLowerCase()} · {workspace.billingAccount.status.toLowerCase()} · {workspace._count.members} people · {workspace._count.accounts} accounts · {workspace._count.posts} posts
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
