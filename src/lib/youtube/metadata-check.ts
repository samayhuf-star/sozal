/** Checks an AI-written title, description, tags and cover text before anything is saved. No I/O, unit tested. */
import { z } from "zod";

import { fitTags, fitTitle, inventedNumbers, keepLinks, stripAngles, YT_DESCRIPTION_MAX } from "@/lib/youtube/metadata-rules";

export interface MetadataSource {
  title: string;
  description: string;
  course: string | null;
  episode: number | null;
  searches: string[];
  frameCount: number;
  /** True when the writer was given the audio of the video. */
  heard: boolean;
}

export interface Metadata {
  title: string;
  description: string;
  hashtags: string[];
  tags: string[];
  coverText: string;
  bestFrame: number | null;
}

const reply = z.object({
  title: z.string().min(4).max(300),
  description: z.string().min(20).max(9000),
  hashtags: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  cover_text: z.string().default(""),
  best_frame: z.number().nullable().default(null),
});

/** Checks the reply before it is used. Throws when it breaks a hard rule, so nothing questionable is saved. */
export function checkMetadata(raw: unknown, input: MetadataSource): Metadata {
  const parsed = reply.parse(raw);
  const title = fitTitle(parsed.title.replace(/#[\p{L}\p{N}_]+/gu, ""));
  const body = stripAngles(parsed.description).replace(/(?:\s*#[\p{L}\p{N}_]+)+\s*$/u, "").trim();
  const source = [input.title, input.description, input.course ?? "", input.episode ?? "", ...input.searches].join(" ");
  // With the audio attached a number can be real; without it, a new number can only be made up.
  if (!input.heard) {
    const invented = inventedNumbers(title + " " + parsed.cover_text + " " + body.replace(/https?:\/\/\S+/g, ""), source);
    if (invented.length) throw new Error("The writer added numbers that are not in the source (" + invented.slice(0, 3).join(", ") + ").");
  }
  if (/\b(guaranteed?|get rich|risk[- ]free)\b/i.test(title + " " + body)) throw new Error("The writer made a promise that could mislead viewers.");
  return {
    title,
    description: keepLinks(body, input.description).slice(0, YT_DESCRIPTION_MAX - 200),
    hashtags: parsed.hashtags,
    tags: fitTags(parsed.tags),
    coverText: stripAngles(parsed.cover_text).replace(/[#"]/g, "").split(/\s+/).filter(Boolean).slice(0, 6).join(" "),
    bestFrame: parsed.best_frame !== null && Number.isInteger(parsed.best_frame) && parsed.best_frame >= 0 && parsed.best_frame < input.frameCount ? parsed.best_frame : null,
  };
}

