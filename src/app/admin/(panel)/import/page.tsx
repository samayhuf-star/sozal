import { AdminBulkImportPanel } from "@/components/admin-bulk-import-panel";
import { prisma } from "@/lib/db";

export default async function AdminImportPage() {
  const brands = await prisma.workspace.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, timezone: true } });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">Bulk import</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload a zip with <code>manifest.json</code> and the images it lists. Each post is scheduled on the brand&apos;s
          connected accounts for the networks it names. Run a check first; nothing is stored until you schedule.
          Posts already scheduled with the same caption and time are skipped, so a zip can be uploaded again safely.
        </p>
      </div>
      <AdminBulkImportPanel brands={brands} />
    </div>
  );
}
