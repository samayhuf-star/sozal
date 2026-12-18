import { prisma } from "@/lib/db";

export default async function AdminAuditPage() {
  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { actor: true },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">Audit log</h1>
      {logs.length === 0 ? (
        <p className="text-sm text-muted-foreground">No events yet.</p>
      ) : (
        <ul className="divide-y divide-divider rounded-xl border border-border bg-card shadow-card">
          {logs.map((log) => (
            <li key={log.id} className="px-4 py-3 text-sm">
              <p className="font-medium">{log.action}</p>
              <p className="mt-1 text-muted-foreground">
                {log.actor?.email ?? "system"} · {log.entityType} {log.entityId ?? ""} · {log.createdAt.toISOString()}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
