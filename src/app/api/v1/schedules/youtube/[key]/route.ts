import { corsPreflight } from "@/lib/api-auth";
import { runYoutubeDecision } from "@/lib/api-youtube-decision";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * One YouTube Schedule item (key like "post:<id>" or "feed:<course>:<n>"; URL-encode it).
 * Body: { action?: "edit", title?, description?, hashtags?, tags?, thumbnailUrl?, publishAt? } or { action: "approve" | "remove" | "reset" }.
 */
export const PATCH = async (request: Request, ctx: { params: Promise<{ key: string }> }) => {
  const { key } = await ctx.params;
  return runYoutubeDecision(request, decodeURIComponent(key));
};

export const OPTIONS = corsPreflight;
