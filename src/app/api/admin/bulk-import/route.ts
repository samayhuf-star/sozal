import { NextResponse } from "next/server";

import { audit } from "@/lib/audit";
import { getCurrentUser, isSameOriginRequest, userIsAdmin } from "@/lib/auth";
import { runBulkImport } from "@/lib/bulk-import";
import { withApi } from "@/lib/api-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ZIP_MAX = 60 * 1024 * 1024;

export const POST = withApi(async (request: Request) => {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user || !userIsAdmin(user)) return NextResponse.json({ error: "Admins only." }, { status: 403 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Send the zip as multipart form data." }, { status: 400 });
  }
  const brandId = String(form.get("brandId") ?? "");
  const dryRun = String(form.get("dryRun") ?? "true") !== "false";
  const file = form.get("zip");
  if (!brandId) return NextResponse.json({ error: "Pick a brand." }, { status: 400 });
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Attach a zip file." }, { status: 400 });
  if (file.size > ZIP_MAX) return NextResponse.json({ error: "The zip must be 60 MB or smaller." }, { status: 400 });

  const outcome = await runBulkImport({
    workspaceId: brandId,
    authorId: user.id,
    zip: Buffer.from(await file.arrayBuffer()),
    dryRun,
  });
  if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: 400 });

  if (!outcome.dryRun) {
    await audit({
      actorId: user.id,
      action: "admin.bulk_import",
      entityType: "workspace",
      entityId: brandId,
      metadata: { file: file.name, counts: outcome.counts },
    });
  }
  return NextResponse.json(outcome);
});
