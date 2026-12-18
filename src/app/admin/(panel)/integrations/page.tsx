import { AdminIntegrationsPanel } from "@/components/admin-integrations-panel";
import { prisma } from "@/lib/db";
import { integrationStatus, maskSecret } from "@/lib/settings";

export default async function AdminIntegrationsPage() {
  const [integrations, webhooks, brands] = await Promise.all([
    integrationStatus(),
    prisma.customerWebhook.findMany({
      orderBy: { createdAt: "desc" },
      include: { workspace: { select: { name: true } } },
    }),
    prisma.workspace.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">Integrations</h1>
      <AdminIntegrationsPanel
        integrations={integrations}
        brands={brands}
        webhooks={webhooks.map((hook) => ({
          id: hook.id,
          url: hook.url,
          events: hook.events,
          enabled: hook.enabled,
          workspaceId: hook.workspaceId,
          workspaceName: hook.workspace.name,
          maskedSecret: maskSecret(hook.secret) ?? "••••",
        }))}
      />
    </div>
  );
}
