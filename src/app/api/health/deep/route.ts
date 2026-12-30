import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { evaluateHealth, OVERDUE_GRACE_MS } from "@/lib/health";

export const dynamic = "force-dynamic";

/** Real health: database and overdue posts. The deploy check stays on /api/health, which only says the process is up. */
export async function GET() {
  let databaseOk = false;
  let overduePosts: number | null = null;
  try {
    overduePosts = await prisma.post.count({
      where: { status: "SCHEDULED", postformePostId: null, dismissedAt: null, scheduledAt: { lte: new Date(Date.now() - OVERDUE_GRACE_MS) } },
    });
    databaseOk = true;
  } catch {
    databaseOk = false;
  }
  const report = evaluateHealth({ databaseOk, overduePosts });
  return NextResponse.json(report, { status: report.ok ? 200 : 503 });
}
