/** Works out how a video link can be played inside Sozal. Pure, unit tested. */

export type PreviewSource =
  /** A media file the browser plays directly. */
  | { kind: "file"; url: string }
  /** A YouTube video, played in YouTube's own player. */
  | { kind: "youtube"; embedUrl: string; openUrl: string }
  /** A Google Drive file. Drive only plays it for people the file is shared with. */
  | { kind: "drive"; embedUrl: string; openUrl: string };

const YOUTUBE_ID = /^[\w-]{11}$/;
const DRIVE_ID = /^[\w-]{20,80}$/;

export function driveFileUrl(id: string): string {
  return "https://drive.google.com/file/d/" + id + "/view";
}

export function previewSource(url: string | null | undefined): PreviewSource | null {
  const clean = (url ?? "").trim();
  if (!clean) return null;
  if (clean.startsWith("/") && !clean.startsWith("//")) return { kind: "file", url: clean };
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const host = parsed.hostname.replace(/^(www|m)\./, "");
  if (host === "youtu.be" || host === "youtube.com" || host === "youtube-nocookie.com") {
    const parts = parsed.pathname.split("/").filter(Boolean);
    const id = host === "youtu.be" ? parts[0] : ["shorts", "embed", "live"].includes(parts[0]) ? parts[1] : parsed.searchParams.get("v");
    if (!id || !YOUTUBE_ID.test(id)) return null;
    return { kind: "youtube", embedUrl: "https://www.youtube.com/embed/" + id + "?autoplay=1&rel=0&playsinline=1", openUrl: "https://www.youtube.com/watch?v=" + id };
  }
  if (host === "drive.google.com") {
    const id = /\/file\/d\/([^/]+)/.exec(parsed.pathname)?.[1] ?? parsed.searchParams.get("id");
    if (!id || !DRIVE_ID.test(id)) return null;
    return { kind: "drive", embedUrl: "https://drive.google.com/file/d/" + id + "/preview", openUrl: driveFileUrl(id) };
  }
  return { kind: "file", url: clean };
}
