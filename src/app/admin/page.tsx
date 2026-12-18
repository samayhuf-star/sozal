import { prisma } from "@/lib/db";
import { monthlyEquivalent } from "@/lib/pricing";

export default async function AdminPage() {
  const [users, workspaces, posts, active] = await Promise.all([
    prisma.user.count(),
    prisma.workspace.count(),
    prisma.post.groupBy({ by: ["status"], _count: true }),
    prisma.billingAccount.findMany({
      where: { status: "ACTIVE" },
      select: { amountCents: true, currency: true, interval: true },
    }),
  ]);

  const mrr = new Map<string, number>();
  for (const row of active) {
    const monthly = monthlyEquivalent(row.amountCents, row.interval === "YEAR" ? "year" : "month");
    mrr.set(row.currency, (mrr.get(row.currency) ?? 0) + monthly);
  }
  const count = (status: string) => posts.find((row) => row.status === status)?._count ?? 0;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">Overview</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Users" value={String(users)} />
        <Stat label="Workspaces" value={String(workspaces)} />
        <Stat label="Active subscriptions" value={String(active.length)} />
        <Stat
          label="MRR"
          value={mrr.size === 0 ? "$0.00" : Array.from(mrr.entries()).map(([currency, cents]) => format(cents, currency)).join(" · ")}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Scheduled" value={String(count("SCHEDULED"))} />
        <Stat label="Published" value={String(count("PUBLISHED"))} />
        <Stat label="Failed" value={String(count("FAILED") + count("PARTIAL"))} />
      </div>
      <p className="text-sm text-muted-foreground">MRR adds the monthly amount stored on each billing account. A row with no charge contributes $0. Currencies are not converted.</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-card p-5 border border-border shadow-card">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] tabular-nums">{value}</p>
    </div>
  );
}

function format(cents: number, currency: string) {
  return new Intl.NumberFormat(currency === "inr" ? "en-IN" : "en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(cents / 100);
}
