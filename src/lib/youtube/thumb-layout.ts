/**
 * Text layout for the generated 1280x720 title-card thumbnail. Pure and shared by the image route and the scorer, so
 * "the text fits inside the safe margins" is a checked fact, not a hope. Widths are estimated per character (satori
 * has no measuring API) with a deliberately generous table, so real text is never wider than the estimate.
 */

export const THUMB_W = 1280;
export const THUMB_H = 720;
/** Padding on every side. Nothing is drawn closer to the edge than this. */
export const THUMB_MARGIN = 72;
export const THUMB_TEXT_MAX_WIDTH = THUMB_W - 2 * THUMB_MARGIN;
/** Vertical room for the title: 720 - 2*72 margin - header row (~84) - footer bar (12) - two 36px gaps. */
export const THUMB_TITLE_MAX_HEIGHT = 380;
export const THUMB_TITLE_SIZES = [96, 88, 80, 72, 64, 56, 48, 44] as const;
const LINE_HEIGHT = 1.08;
const TITLE_TRACKING = -2;
const BADGE_WIDTH = 210;

/** Estimated advance of one character at font size 1 (bold sans-serif, generous). */
export function charWidth(char: string): number {
  if (char === " ") return 0.3;
  if (/[WM@%]/.test(char)) return 0.98;
  if (/[A-Z]/.test(char)) return 0.74;
  if (/[0-9]/.test(char)) return 0.64;
  if (/[il.,:;!'|]/.test(char)) return 0.34;
  if (/[fjrt()\-]/.test(char)) return 0.44;
  if (/[mw]/.test(char)) return 0.92;
  return 0.62;
}

export function textWidth(text: string, size: number, tracking = 0): number {
  let total = 0;
  for (const char of text) total += charWidth(char) * size + tracking;
  return total;
}

/** The title as shown on the card: episode/series prefixes are dropped (they are shown as the EP badge). */
export function cleanThumbTitle(raw: string): string {
  return raw.replace(/^(ep|episode)\s*\d+\s*[:\-–—]\s*/i, "").replace(/^[^:#]+#\d+:\s*/, "").replace(/\s*\((ep|episode)\s*\d+\)$/i, "").replace(/\s+/g, " ").trim() || "New video";
}

function wrap(text: string, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  const push = () => {
    if (current) lines.push(current);
    current = "";
  };
  for (const word of text.split(" ")) {
    let rest = word;
    // A single word wider than a line (a long URL, say) is cut by character.
    while (textWidth(rest, size, TITLE_TRACKING) > maxWidth) {
      let cut = rest.length - 1;
      while (cut > 1 && textWidth(rest.slice(0, cut), size, TITLE_TRACKING) > maxWidth) cut -= 1;
      push();
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    const next = current ? current + " " + rest : rest;
    if (textWidth(next, size, TITLE_TRACKING) <= maxWidth) current = next;
    else {
      push();
      current = rest;
    }
  }
  push();
  return lines;
}

function ellipsize(text: string, size: number, maxWidth: number, tracking: number): string {
  if (textWidth(text, size, tracking) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && textWidth(out.trimEnd() + "…", size, tracking) > maxWidth) out = out.slice(0, -1);
  return out.trimEnd() + "…";
}

export interface ThumbLayout {
  title: string;
  titleLines: string[];
  titleSize: number;
  /** True when the title was too long for the card even at the smallest size and was cut with "…". */
  truncated: boolean;
  course: string;
  courseSize: number;
  episode: string;
  /** Estimated widest title line and total title height, for tests and the scorer. */
  maxLineWidth: number;
  titleHeight: number;
  fits: boolean;
}

export function layoutThumb(input: { title: string; course?: string | null; episode?: string | number | null }): ThumbLayout {
  const title = cleanThumbTitle(input.title).slice(0, 160);
  let chosen: { size: number; lines: string[] } | null = null;
  for (const size of THUMB_TITLE_SIZES) {
    const lines = wrap(title, size, THUMB_TEXT_MAX_WIDTH);
    if (lines.length * size * LINE_HEIGHT <= THUMB_TITLE_MAX_HEIGHT) {
      chosen = { size, lines };
      break;
    }
  }
  let truncated = false;
  if (!chosen) {
    const size = THUMB_TITLE_SIZES[THUMB_TITLE_SIZES.length - 1];
    const maxLines = Math.max(1, Math.floor(THUMB_TITLE_MAX_HEIGHT / (size * LINE_HEIGHT)));
    const lines = wrap(title, size, THUMB_TEXT_MAX_WIDTH);
    const kept = lines.slice(0, maxLines);
    kept[kept.length - 1] = ellipsize(kept[kept.length - 1] + " …", size, THUMB_TEXT_MAX_WIDTH, TITLE_TRACKING).replace(/ …$/, "…");
    chosen = { size, lines: kept };
    truncated = true;
  }
  const episode = String(input.episode ?? "").replace(/\D/g, "").slice(0, 4);
  const courseSize = 36;
  const courseRoom = THUMB_TEXT_MAX_WIDTH - (episode ? BADGE_WIDTH : 0);
  const course = ellipsize((input.course ?? "").trim().toUpperCase().slice(0, 80), courseSize, courseRoom, 2);
  const maxLineWidth = Math.max(...chosen.lines.map((line) => textWidth(line, chosen.size, TITLE_TRACKING)));
  const titleHeight = chosen.lines.length * chosen.size * LINE_HEIGHT;
  return {
    title,
    titleLines: chosen.lines,
    titleSize: chosen.size,
    truncated,
    course,
    courseSize,
    episode,
    maxLineWidth,
    titleHeight,
    fits: maxLineWidth <= THUMB_TEXT_MAX_WIDTH && titleHeight <= THUMB_TITLE_MAX_HEIGHT,
  };
}

export const THUMB_LINE_HEIGHT = LINE_HEIGHT;
export const THUMB_TRACKING = TITLE_TRACKING;
