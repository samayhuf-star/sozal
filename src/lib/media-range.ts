/**
 * HTTP Range parsing for media files (RFC 9110 §14), so iOS Safari can play MP4s.
 * Pure functions, no I/O, so they can be unit tested.
 */

export type ByteRangeResult =
  | { kind: "full" }
  | { kind: "partial"; start: number; end: number }
  | { kind: "unsatisfiable" };

/**
 * Parse a Range header against a representation of `total` bytes.
 * - no header, or a unit other than "bytes": full (200), Range ignored
 * - multiple ranges ("bytes=0-1,5-6"): full (200), allowed by RFC 9110
 * - bytes=start-end / bytes=start- / bytes=-suffix: partial (206)
 * - malformed single byte range, start >= total, start > end, suffix 0, empty file: unsatisfiable (416)
 */
export function parseByteRange(header: string | null | undefined, total: number): ByteRangeResult {
  if (!header) return { kind: "full" };
  const value = header.trim();
  const eq = value.indexOf("=");
  if (eq < 0) return { kind: "full" };
  const unit = value.slice(0, eq).trim().toLowerCase();
  if (unit !== "bytes") return { kind: "full" };
  const spec = value.slice(eq + 1).trim();
  if (spec.includes(",")) return { kind: "full" };

  const match = /^(\d*)\s*-\s*(\d*)$/.exec(spec);
  if (!match || (match[1] === "" && match[2] === "")) return { kind: "unsatisfiable" };
  if (total <= 0) return { kind: "unsatisfiable" };

  if (match[1] === "") {
    // suffix range: last N bytes
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix === 0) return { kind: "unsatisfiable" };
    const length = Math.min(suffix, total);
    return { kind: "partial", start: total - length, end: total - 1 };
  }

  const start = Number(match[1]);
  if (!Number.isSafeInteger(start) || start >= total) return { kind: "unsatisfiable" };

  if (match[2] === "") return { kind: "partial", start, end: total - 1 };

  let end = Number(match[2]);
  if (!Number.isSafeInteger(end) || start > end) return { kind: "unsatisfiable" };
  if (end >= total) end = total - 1;
  return { kind: "partial", start, end };
}
