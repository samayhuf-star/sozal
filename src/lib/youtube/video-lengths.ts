import "server-only";

import { prisma } from "@/lib/db";
import { SHORT_MAX_SECONDS } from "@/lib/youtube/metadata-rules";
import { parseIsoDuration, watchHtmlSeconds } from "@/lib/youtube/video-form";
import type { ChannelVideo } from "@/lib/youtube/channel-core";

const REQUEST_TIMEOUT_MS = 5000;
const BUDGET_MS = 25_000;
const CONCURRENCY = 8;
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  Cookie: "CONSENT=YES+1; SOCS=CAI",
};

async function get(url: string, redirect: RequestRedirect = "follow") {
  return fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), cache: "no-store", headers: HEADERS, redirect }).catch(() => null);
}

async function lengthsFromApi(ids: string[], apiKey: string) {
  const out = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 50) {
    const response = await get(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${ids.slice(i, i + 50).join(",")}&key=${encodeURIComponent(apiKey)}`);
    if (!response?.ok) continue;
    const body = (await response.json().catch(() => null)) as { items?: Array<{ id: string; contentDetails?: { duration?: string } }> } | null;
    for (const item of body?.items ?? []) {
      const seconds = parseIsoDuration(item.contentDetails?.duration);
      if (seconds) out.set(item.id, seconds);
    }
  }
  return out;
}

/** youtube.com/shorts/<id> opens for a Short and redirects to /watch for any other video. Null when YouTube did not say. */
async function opensAsShort(id: string): Promise<boolean | null> {
  const response = await get(`https://www.youtube.com/shorts/${id}`, "manual");
  if (!response) return null;
  await response.body?.cancel().catch(() => undefined);
  if (response.status === 200) return true;
  return response.status >= 300 && response.status < 400 && /\/watch\b/.test(response.headers.get("location") ?? "") ? false : null;
}

/**
 * Fill in each video's length and settle whether it is a Short. Neither ever changes, so each video is looked up once and
 * kept. A sync stops looking after 25 seconds and the next one carries on. Private videos cannot be read from outside.
 */
export async function withVideoLengths(videos: ChannelVideo[], apiKey: string | null): Promise<ChannelVideo[]> {
  const readable = videos.filter((video) => (video.visibility === "public" || video.visibility === "unlisted") && /^[\w-]{11}$/.test(video.id));
  try {
    const rows = await prisma.youtubeVideoLength.findMany({ where: { videoId: { in: videos.map((video) => video.id) } } });
    const known = new Map(rows.map((row) => [row.videoId, { seconds: row.seconds, isShort: row.isShort }]));
    const missing = readable.filter((video) => !known.has(video.id));
    if (missing.length > 0) {
      const deadline = Date.now() + BUDGET_MS;
      const fromApi = apiKey ? await lengthsFromApi(missing.map((video) => video.id), apiKey) : new Map<string, number>();
      let next = 0;
      const worker = async () => {
        while (next < missing.length && Date.now() < deadline) {
          const video = missing[next++];
          let seconds = fromApi.get(video.id) ?? null;
          if (seconds === null) {
            const page = await get(`https://www.youtube.com/watch?v=${video.id}`);
            seconds = page?.ok ? watchHtmlSeconds(await page.text().catch(() => "")) : null;
          }
          if (seconds === null) continue;
          const isShort = seconds > SHORT_MAX_SECONDS ? false : await opensAsShort(video.id);
          if (isShort === null) continue;
          known.set(video.id, { seconds, isShort });
          await prisma.youtubeVideoLength.upsert({ where: { videoId: video.id }, create: { videoId: video.id, seconds, isShort }, update: { seconds, isShort } });
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, missing.length) }, worker));
    }
    return videos.map((video) => {
      const fact = known.get(video.id);
      return fact ? { ...video, durationSec: fact.seconds, isShort: fact.isShort, formKnown: true } : video;
    });
  } catch (error) {
    console.warn("[sozal] video lengths unavailable", error instanceof Error ? error.message : error);
    return videos;
  }
}
