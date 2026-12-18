import { AdminTokensPanel } from "@/components/admin-tokens-panel";
import { prisma } from "@/lib/db";

export default async function AdminTokensPage() {
  const [tokens, brands] = await Promise.all([
    prisma.apiKey.findMany({
      orderBy: { createdAt: "desc" },
      include: { workspace: { select: { name: true } } },
    }),
    prisma.workspace.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">API & Tokens</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Named tokens are accepted as <code>Authorization: Bearer</code> on <code>/api/v1</code> and internal admin routes.
          A bootstrap superadmin token can also be set with the <code>SOZAL_SUPERADMIN_TOKEN</code> environment variable.
        </p>
      </div>
      <AdminTokensPanel
        brands={brands}
        tokens={tokens.map((token) => ({
          id: token.id,
          name: token.name,
          prefix: token.prefix,
          scope: token.scope,
          workspaceName: token.workspace?.name ?? null,
          lastUsedAt: token.lastUsedAt ? token.lastUsedAt.toISOString() : null,
          revokedAt: token.revokedAt ? token.revokedAt.toISOString() : null,
          createdAt: token.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
