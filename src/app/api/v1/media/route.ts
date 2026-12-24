import { corsPreflight } from "@/lib/api-auth";
import { jsonError, jsonOk, requireApiAuth, workspaceFilter, workspaceScope, workspaceWhere } from "@/lib/api-auth";
import { fetchRemoteMedia, storeApiMedia } from "@/lib/api-media";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api-error";

export const dynamic = "force-dynamic";

/** List a brand's ready media. */
export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const requested = url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId");
  const filter = workspaceFilter(auth.principal, requested);
  if ("error" in filter) return jsonError("forbidden", 403);
  if (filter.ids !== null && filter.ids.length === 0) return jsonOk({ media: [] });
  if (filter.ids === null && !requested) return jsonError("brandId is required", 400);
  const kind = (url.searchParams.get("type") ?? url.searchParams.get("kind") ?? "").toUpperCase();
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit") ?? 100) || 100));
  const media = await prisma.mediaAsset.findMany({
    where: { ...workspaceWhere(filter), status: "ready", ...(kind === "IMAGE" || kind === "VIDEO" ? { kind: kind as "IMAGE" | "VIDEO" } : {}) },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, kind: true, filename: true, contentType: true, sizeBytes: true, publicUrl: true, createdAt: true },
  });
  return jsonOk({ media });
});

/**
 * Upload a picture or video for a brand. Either multipart/form-data with fields
 * brandId + file, or JSON { brandId, sourceUrl } to have the server download a public URL.
 * Returns a media id to pass as mediaIds on POST /api/v1/posts.
 */
export const POST = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const type = request.headers.get("content-type") ?? "";
  let brandId = "";
  let file: { body: Buffer; contentType: string; filename: string } | null = null;

  if (type.startsWith("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) return jsonError("invalid form data", 400);
    brandId = String(form.get("brandId") ?? "");
    const part = form.get("file");
    if (!part || typeof part === "string") return jsonError("file is required", 400);
    file = { body: Buffer.from(await part.arrayBuffer()), contentType: part.type, filename: part.name };
  } else {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return jsonError("send multipart/form-data with file, or JSON with sourceUrl", 400);
    }
    brandId = String(body.brandId ?? "");
    if (typeof body.sourceUrl !== "string") return jsonError("sourceUrl is required for JSON uploads", 400);
    const fetched = await fetchRemoteMedia(body.sourceUrl);
    if (!fetched.ok) return jsonError(fetched.error, fetched.status);
    file = { body: fetched.body, contentType: fetched.contentType, filename: typeof body.filename === "string" ? body.filename : fetched.filename };
  }

  if (!brandId) return jsonError("brandId is required", 400);
  const scope = workspaceScope(auth.principal, brandId);
  if (scope === "__denied__" || scope === "__none__") return jsonError("forbidden", 403);
  const result = await storeApiMedia({ workspaceId: brandId, ...file });
  if (!result.ok) return jsonError(result.error, result.status);
  return jsonOk({ media: result.media }, 201);
});

export const OPTIONS = corsPreflight;
