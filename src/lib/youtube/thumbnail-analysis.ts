/**
 * What is known about a thumbnail, and how that turns into a 0-100 score. Pure (no I/O): the server fetches and decodes
 * uploaded images in `thumbnail-fetch.ts` and hands the measurements here. Generated Sozal title cards are recognised by
 * their URL and checked with the same text layout the image route draws, so they are never treated as custom designs.
 */
import { layoutThumb, THUMB_H, THUMB_W } from "@/lib/youtube/thumb-layout";

export type ThumbnailAnalysis =
  | { kind: "none" }
  | { kind: "generated"; url: string; fits: boolean; truncated: boolean; titleSize: number; lines: number }
  | { kind: "image"; url: string; width: number; height: number; /** 0-1 mean brightness */ luminance: number; /** 0-1 standard deviation of brightness */ contrast: number; bytes: number | null }
  | { kind: "unreachable"; url: string; reason: string }
  | { kind: "unanalysed"; url: string; reason: string };

const GENERATED_PATH = /\/api\/youtube-schedule\/thumb\/?$/;

export function isGeneratedThumbUrl(url: string): boolean {
  try {
    return GENERATED_PATH.test(new URL(url, "https://placeholder.invalid").pathname);
  } catch {
    return false;
  }
}

/** Layout facts for a Sozal-generated title card, read from its own query string. */
export function analyseGeneratedThumb(url: string): ThumbnailAnalysis {
  const params = new URL(url, "https://placeholder.invalid").searchParams;
  const layout = layoutThumb({ title: params.get("t") ?? "", course: params.get("c"), episode: params.get("e") });
  return { kind: "generated", url, fits: layout.fits, truncated: layout.truncated, titleSize: layout.titleSize, lines: layout.titleLines.length };
}

/**
 * The analysis to score for this URL: generated cards are computed here, an empty URL is "none", and a measured analysis
 * is used only if it was measured for this exact URL (so an edited URL never borrows the old image's numbers).
 */
export function resolveAnalysis(url: string | null | undefined, measured?: ThumbnailAnalysis | null): ThumbnailAnalysis {
  const clean = (url ?? "").trim();
  if (!clean) return { kind: "none" };
  if (isGeneratedThumbUrl(clean)) return analyseGeneratedThumb(clean);
  if (measured && measured.kind !== "none" && measured.url === clean) return measured;
  return { kind: "unanalysed", url: clean, reason: /^https:\/\//i.test(clean) ? "This image has not been measured yet." : "This is a frame taken from the video file, not an image URL, so it was not measured." };
}

export interface ThumbnailScore {
  /** null = nothing to judge, so the part is left out of the overall score. */
  score: number | null;
  reason: string;
}

const pct = (value: number) => Math.round(value * 100);

export function scoreThumbnailAnalysis(analysis: ThumbnailAnalysis): ThumbnailScore {
  switch (analysis.kind) {
    case "none":
      return { score: 0, reason: "No thumbnail yet. Add a 1280x720 image." };
    case "unanalysed":
      return { score: null, reason: analysis.reason + " Left out of the overall score." };
    case "unreachable":
      return { score: 5, reason: "The image could not be checked: " + analysis.reason };
    case "generated": {
      // A title card is a safe fallback, not a designed thumbnail: it tops out at 60 however well it fits.
      if (analysis.truncated) return { score: 35, reason: "Sozal title card, 1280x720. The title is too long for the card and is cut with an ellipsis. Shorten the title or upload a designed image." };
      const readable = analysis.titleSize >= 64 && analysis.lines <= 3;
      return {
        score: readable ? 60 : 52,
        reason: "Sozal title card, 1280x720, text fits inside the margins" + (readable ? "" : " (small, multi-line text)") + ". It is a template, not a custom thumbnail: upload a designed 1280x720 image to score higher.",
      };
    }
    case "image": {
      const notes: string[] = [];
      const ratio = analysis.width / analysis.height;
      const sixteenNine = Math.abs(ratio - 16 / 9) / (16 / 9) <= 0.02;
      let size = 0;
      if (sixteenNine && analysis.width >= THUMB_W && analysis.height >= THUMB_H) {
        size = 35;
        notes.push(`${analysis.width}x${analysis.height}, 16:9`);
      } else if (sixteenNine && analysis.width >= 640) {
        size = 20;
        notes.push(`${analysis.width}x${analysis.height} is 16:9 but under 1280x720`);
      } else {
        size = 5;
        notes.push(`${analysis.width}x${analysis.height} is not 16:9 (YouTube crops it)`);
      }
      const blank = analysis.contrast < 0.03;
      let brightness = 0;
      if (analysis.luminance >= 0.2 && analysis.luminance <= 0.8) brightness = 25;
      else if (analysis.luminance >= 0.1 && analysis.luminance <= 0.9) brightness = 14;
      else brightness = 4;
      notes.push("brightness " + pct(analysis.luminance) + "%" + (brightness < 25 ? " (too " + (analysis.luminance < 0.5 ? "dark" : "bright") + ")" : ""));
      const contrast = Math.min(25, Math.round((analysis.contrast / 0.18) * 25));
      notes.push("contrast " + pct(analysis.contrast) + "%" + (contrast < 25 ? " (flat)" : ""));
      const file = analysis.bytes === null ? 10 : analysis.bytes <= 2 * 1024 * 1024 ? 15 : 5;
      if (analysis.bytes !== null && analysis.bytes > 2 * 1024 * 1024) notes.push("file over YouTube's 2 MB limit");
      if (blank) return { score: Math.min(10, size / 3), reason: "The image looks blank (no variation). " + notes.join(", ") + "." };
      return { score: Math.max(0, Math.min(100, size + brightness + contrast + file)), reason: notes.join(", ") + ". Text placement inside the safe margins is not checked for uploaded images." };
    }
  }
}
