import { setUserSuspended } from "@/actions/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { prisma } from "@/lib/db";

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
      <ul className="divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
        {users.map((user) => (
          <li key={user.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <span>
              <span className="font-medium">{user.name ?? user.email}</span>
              <span className="mt-1 block text-muted-foreground">
                {user.email} · {user._count.memberships} brands · {user.billing?.status.toLowerCase() ?? "no billing"}
                {user.suspendedAt ? " · suspended" : ""}
              </span>
            </span>
            <form action={async () => { "use server"; await setUserSuspended(user.id, !user.suspendedAt); }}>
              <Button type="submit" size="sm" variant="outline">{user.suspendedAt ? "Restore" : "Suspend"}</Button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
