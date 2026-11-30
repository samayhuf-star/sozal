import "server-only";

import { prisma } from "@/lib/db";
import { entitlementsFor } from "@/lib/entitlements";
import { appUrl } from "@/lib/env";
import { putObject } from "@/lib/storage";

const IMAGE = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const VIDEO = new Set(["video/mp4", "video/quicktime", "video/webm"]);
const IMAGE_MAX = 8 * 1024 * 1024;
const VIDEO_MAX = 100 * 1024 * 1024;

/** Store an uploaded file for a brand and mark it ready, mirroring presign + complete. */
export async function storeApiMedia(input: { workspaceId: string; filename: string; contentType: string; body: Buffer }) {
  const contentType = input.contentType.split(";")[0].trim().toLowerCase();
  const kind = IMAGE.has(contentType) ? "IMAGE" : VIDEO.has(contentType) ? "VIDEO" : null;
  if (!kind) return { ok: false as const, status: 400, error: "Use a JPEG, PNG, WebP, GIF, MP4, MOV, or WebM file." };
  const size = input.body.byteLength;
  if (size <= 0) return { ok: false as const, status: 400, error: "That file is empty." };
  if (kind === "IMAGE" && size > IMAGE_MAX) return { ok: false as const, status: 400, error: "Images must be 8 MB or smaller." };
  if (kind === "VIDEO" && size > VIDEO_MAX) return { ok: false as const, status: 400, error: "Videos must be 100 MB or smaller." };

  const workspace = await prisma.workspace.findUnique({
    where: { id: input.workspaceId },
    include: { billingAccount: { include: { owner: { select: { email: true } } } } },
  });
  if (!workspace) return { ok: false as const, status: 404, error: "Brand not found." };
  if (kind === "VIDEO") {
    const ent = entitlementsFor(workspace.billingAccount, workspace.billingAccount.owner?.email);
    if (!ent.unlimited && Number.isFinite(ent.videoStorageBytes) && workspace.videoBytes + BigInt(size) > BigInt(ent.videoStorageBytes)) {
      return { ok: false as const, status: 400, error: "This brand is at its video storage cap." };
    }
  }

  const asset = await prisma.mediaAsset.create({
    data: {
      workspaceId: workspace.id,
      kind,
      filename: input.filename.slice(0, 180) || "upload",
      contentType,
      sizeBytes: size,
      storageKey: "pending",
      status: "pending",
    },
  });
  const storageKey = `${workspace.id}/${asset.id}`;
  const stored = await putObject(storageKey, input.body, contentType);
  const publicUrl = stored.publicUrl ?? `${appUrl()}/api/media/file/${asset.id}`;
  const ready = await prisma.mediaAsset.update({
    where: { id: asset.id },
    data: { storageKey, publicUrl, status: "ready" },
    select: { id: true, kind: true, filename: true, contentType: true, sizeBytes: true, publicUrl: true, createdAt: true },
  });
  if (kind === "VIDEO") {
    await prisma.workspace.update({ where: { id: workspace.id }, data: { videoBytes: { increment: BigInt(size) } } });
  }
  return { ok: true as const, media: ready };
}

/** Fetch a public http(s) URL server-side (no private hosts) and store it. */
export async function fetchRemoteMedia(sourceUrl: string) {
  let url: URL;
  try {
    url = new URL(sourceUrl);
  } catch {
    return { ok: false as const, status: 400, error: "sourceUrl is not a valid URL." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false as const, status: 400, error: "sourceUrl must be http(s)." };
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".internal") || host.endsWith(".local") || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$|\[?f[cd])/.test(host)) {
    return { ok: false as const, status: 400, error: "sourceUrl must be a public address." };
  }
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20000) }).catch(() => null);
  if (!res || !res.ok) return { ok: false as const, status: 400, error: `Could not download sourceUrl (${res?.status ?? "network error"}).` };
  const length = Number(res.headers.get("content-length") ?? 0);
  if (length > VIDEO_MAX) return { ok: false as const, status: 400, error: "File is too large." };
  const body = Buffer.from(await res.arrayBuffer());
  const filename = decodeURIComponent(url.pathname.split("/").pop() || "upload");
  return { ok: true as const, body, contentType: res.headers.get("content-type") ?? "", filename };
}
