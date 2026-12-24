import { corsPreflight, jsonError, jsonOk, requireApiAuth, workspaceFilter } from "@/lib/api-auth";
import { withApi } from "@/lib/api-error";
import { prisma } from "@/lib/db";
import { listChannels } from "@/lib/youtube/channels";

export const dynamic = "force-dynamic";

/** YouTube channels of the brands this token can reach: Google-connected channels and quick-added public channels. */
export const GET = withApi(async (request: Request) => {
  const auth = await requireApiAuth(request);
  if ("error" in auth) return auth.error;
  const url = new URL(request.url);
  const filter = workspaceFilter(auth.principal, url.searchParams.get("brandId") ?? url.searchParams.get("workspaceId"));
  if ("error" in filter) return jsonError("forbidden", 403);
  const brands = await prisma.workspace.findMany({
    where: filter.ids === null ? undefined : { id: { in: filter.ids } },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });
  const channels = await listChannels(brands);
  const includeVideos = url.searchParams.get("videos") === "1";
  if (!includeVideos) return jsonOk({ channels });

  const { getChannelPayloadByKey } = await import("@/lib/youtube/channels");
  const ids = brands.map((b) => b.id);
  const detailed = [];
  for (const channel of channels) {
    const payload = await getChannelPayloadByKey(channel.key, ids).catch(() => null);
    detailed.push({ ...channel, data: payload && "connected" in payload && payload.connected === false ? null : payload });
  }
  return jsonOk({ channels: detailed });
});

export const OPTIONS = corsPreflight;
