import { corsPreflight } from "@/lib/api-auth";
import { runYoutubeDecision } from "@/lib/api-youtube-decision";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * YouTube Schedule actions (admin tokens, write scope). Body is the same as the YouTube Schedule page:
 * { action: "approve" | "remove" | "reset", keys: [...] , note? }
 * { action: "reschedule", keys: [...], request: { mode: "shift", days } | { mode: "set", at: "YYYY-MM-DDTHH:MM" } } (BDT)
 * { action: "edit", key, title?, description?, hashtags?, tags?, thumbnailUrl?, publishAt? }
 */
export const POST = (request: Request) => runYoutubeDecision(request);

export const OPTIONS = corsPreflight;
