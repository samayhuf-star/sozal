import { NextResponse } from "next/server";

import { getAdminAnalytics, parseFilters } from "@/lib/admin-analytics";
import { getCurrentUser, userIsAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

function csv(rows: (string | number | null)[][]) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const text = cell === null ? "" : String(cell);
          const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
          return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(","),
    )
    .join("\n");
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || !userIsAdmin(user)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });

  const url = new URL(request.url);
  const filters = parseFilters({
    days: url.searchParams.get("days") ?? undefined,
    platform: url.searchParams.get("platform") ?? undefined,
    workspace: url.searchParams.get("workspace") ?? undefined,
  });
  const data = await getAdminAnalytics(filters);
  const s = data.series;

  const rows: (string | number | null)[][] = [["date", "followers", "posts_published", "views", "likes", "comments", "shares", "new_users"]];
  s.days.forEach((day, i) => rows.push([day, s.followers[i], s.posts[i], s.views[i], s.likes[i], s.comments[i], s.shares[i], s.signups[i]]));
  rows.push([]);
  rows.push(["platform", "accounts", "followers", "posts", "views", "likes", "comments", "shares"]);
  for (const p of data.platforms) rows.push([p.label, p.accounts, p.followers, p.posts, p.views, p.likes, p.comments, p.shares]);
  rows.push([]);
  rows.push(["account", "brand", "followers", "change", "following"]);
  for (const a of data.accounts) rows.push([`${a.platform} @${a.username}`, a.brand, a.followers, a.change, a.following]);

  return new NextResponse(csv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sozal-analytics-${data.range.from}_${data.range.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
