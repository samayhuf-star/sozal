import "server-only";

import { relatedSearches, searchSeeds } from "@/lib/youtube/metadata-rules";

/**
 * What people really type into YouTube search (US, English), used as related tags.
 * This is YouTube's public autocomplete. It has no contract, so any failure simply returns fewer suggestions.
 */
async function suggest(query: string): Promise<string[]> {
  try {
    const params = new URLSearchParams({ client: "firefox", ds: "yt", hl: "en", gl: "US", q: query });
    const response = await fetch("https://suggestqueries.google.com/complete/search?" + params.toString(), { signal: AbortSignal.timeout(4000), headers: { Accept: "application/json" } });
    if (!response.ok) return [];
    const json = JSON.parse(await response.text()) as unknown;
    const list = Array.isArray(json) && Array.isArray(json[1]) ? (json[1] as unknown[]) : [];
    return list.filter((item): item is string => typeof item === "string" && item.length <= 60);
  } catch {
    return [];
  }
}

export async function relatedYoutubeSearches(title: string, course: string | null, text: string): Promise<string[]> {
  const found = await Promise.all(searchSeeds(title, course).map(suggest));
  return relatedSearches([...new Set(found.flat())], [title, course ?? "", text].join(" ")).slice(0, 12);
}
