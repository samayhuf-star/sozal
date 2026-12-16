import Link from "next/link";

import { AdminUsersPanel } from "@/components/admin-users-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseUserFilters, USER_PAGE_SIZE, userOrder, userWhere } from "@/lib/admin-users-query";
import { prisma } from "@/lib/db";
import { presentBilling } from "@/lib/entitlements";

const selectClass = "h-11 rounded-full border border-input bg-background px-3 text-sm";

type Params = { q?: string; role?: string; plan?: string; status?: string; sort?: string; page?: string };

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<Params> }) {
  const filters = parseUserFilters(await searchParams);
  const where = userWhere(filters);
  const [total, users, admins, suspended] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: userOrder(filters.sort),
      skip: (filters.page - 1) * USER_PAGE_SIZE,
      take: USER_PAGE_SIZE,
      include: { billing: true, _count: { select: { memberships: true } } },
    }),
    prisma.user.count({ where: { platformRole: "ADMIN" } }),
    prisma.user.count({ where: { suspendedAt: { not: null } } }),
  ]);

  const pages = Math.max(1, Math.ceil(total / USER_PAGE_SIZE));
  const link = (page: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...filters, page: String(page) })) {
      if (value && !(key === "sort" && value === "newest") && !(key === "page" && value === "1")) query.set(key, String(value));
    }
    const text = query.toString();
    return `/admin/users${text ? `?${text}` : ""}`;
  };
  const exportQuery = new URLSearchParams();
  for (const key of ["q", "role", "plan", "status", "sort"] as const) if (filters[key]) exportQuery.set(key, filters[key]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-normal tracking-[-0.03em]">Users</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {total.toLocaleString()} matching · {admins} admins · {suspended} suspended
          </p>
        </div>
        <Button asChild variant="outline">
          <a href={`/admin/users/export?${exportQuery.toString()}`}>Export CSV</a>
        </Button>
      </div>

      <form className="flex flex-wrap items-center gap-2" action="/admin/users">
        <Input name="q" defaultValue={filters.q} placeholder="Search email or name" className="max-w-xs" />
        <select name="role" defaultValue={filters.role} className={selectClass} aria-label="Role">
          <option value="">All roles</option>
          <option value="USER">Users</option>
          <option value="ADMIN">Admins</option>
        </select>
        <select name="plan" defaultValue={filters.plan} className={selectClass} aria-label="Plan">
          <option value="">All plans</option>
          <option value="TRIAL">Trial</option>
          <option value="INDIVIDUAL">Individual</option>
          <option value="AGENCY">Agency</option>
          <option value="ENTERPRISE">Enterprise</option>
        </select>
        <select name="status" defaultValue={filters.status} className={selectClass} aria-label="Status">
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
        <select name="sort" defaultValue={filters.sort} className={selectClass} aria-label="Sort">
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="email">Email A–Z</option>
        </select>
        <Button type="submit" variant="outline">Apply</Button>
        <Button asChild variant="ghost">
          <Link href="/admin/users">Reset</Link>
        </Button>
      </form>

      <AdminUsersPanel
        users={users.map((user) => ({
          id: user.id,
          email: user.email,
          name: user.name,
          platformRole: user.platformRole,
          plan: user.billing ? presentBilling(user.billing.plan).plan : null,
          billingStatus: user.billing ? presentBilling(user.billing.plan).billingStatus : null,
          brands: user._count.memberships,
          suspended: Boolean(user.suspendedAt),
        }))}
      />

      {users.length === 0 ? <p className="text-sm text-muted-foreground">No users match these filters.</p> : null}

      {pages > 1 ? (
        <nav className="flex items-center justify-between text-sm" aria-label="Pagination">
          <span className="text-muted-foreground">Page {filters.page} of {pages}</span>
          <div className="flex gap-2">
            {filters.page > 1 ? (
              <Button asChild variant="outline" size="sm"><Link href={link(filters.page - 1)}>Previous</Link></Button>
            ) : null}
            {filters.page < pages ? (
              <Button asChild variant="outline" size="sm"><Link href={link(filters.page + 1)}>Next</Link></Button>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
