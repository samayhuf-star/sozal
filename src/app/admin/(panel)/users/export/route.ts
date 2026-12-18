import { NextResponse } from "next/server";

import { parseUserFilters, userOrder, userWhere } from "@/lib/admin-users-query";
import { getCurrentUser, userIsAdmin } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

function cell(value: unknown) {
  const text = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || !userIsAdmin(user)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });

  const url = new URL(request.url);
  const filters = parseUserFilters(Object.fromEntries(url.searchParams.entries()));
  const users = await prisma.user.findMany({
    where: userWhere(filters),
    orderBy: userOrder(filters.sort),
    take: 10000,
    include: { billing: true, _count: { select: { memberships: true } } },
  });

  const lines = [["email", "name", "role", "plan", "billing_status", "brands", "suspended", "created_at"].join(",")];
  for (const u of users) {
    lines.push(
      [u.email, u.name, u.platformRole, u.billing?.plan, u.billing?.status, u._count.memberships, Boolean(u.suspendedAt), u.createdAt].map(cell).join(","),
    );
  }
  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sozal-users-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
