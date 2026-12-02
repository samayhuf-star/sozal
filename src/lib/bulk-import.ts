import "server-only";

import type { SocialPlatform } from "@prisma/client";

import { storeApiMedia } from "@/lib/api-media";
import { writePost } from "@/lib/api-posts";
import { prisma } from "@/lib/db";
import { zonedInputToUtc } from "@/lib/time";
import { cleanZipPath, readZip } from "@/lib/zip";

/*
 * Bulk import: one zip holds manifest.json plus the media it names.
 *
 * {
 *   "version": 1,
 *   "timezone": "Asia/Kolkata",            // optional, defaults to the brand's timezone
 *   "posts": [{
 *     "ref": "stargaze/december-sky",      // optional label shown in results
 *     "caption": "…",
 *     "scheduledLocal": "2026-12-04T06:00", // local time in the timezone above
 *     "platforms": ["FACEBOOK", "PINTEREST"],
 *     "accounts": ["samayhuf"],            // optional: usernames, when a brand has two accounts on one network
 *     "files": ["stargaze/december-sky/01.jpg", "…"]
 *   }]
 * }
 *
 * Pinterest needs no board: Post for Me pins to the account's first board (or makes one),
 * and a pin shows the first image only.
 */

const PLATFORMS = new Set<string>(["INSTAGRAM", "FACEBOOK", "TIKTOK", "TIKTOK_BUSINESS", "LINKEDIN", "X", "YOUTUBE", "THREADS", "PINTEREST", "BLUESKY", "QUORA"]);
const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
const MAX_POSTS = 200;
const IMAGE_MAX = 8 * 1024 * 1024;

type ManifestPost = {
  ref?: string;
  caption?: string;
  scheduledLocal?: string;
  platforms?: string[];
  accounts?: string[];
  files?: string[];
};

export type BulkResult = {
  ref: string;
  scheduledLocal: string;
  scheduledAt: string | null;
  accounts: string[];
  files: number;
  status: "ready" | "scheduled" | "skipped" | "error";
  message: string;
  postId?: string;
};

export type BulkImportOutcome =
  | { ok: false; error: string }
  | { ok: true; dryRun: boolean; brand: string; timezone: string; results: BulkResult[]; counts: Record<BulkResult["status"], number> };

function contentTypeFor(path: string) {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return TYPES[ext] ?? null;
}

function tally(results: BulkResult[]) {
  const counts = { ready: 0, scheduled: 0, skipped: 0, error: 0 };
  for (const item of results) counts[item.status] += 1;
  return counts;
}

export async function runBulkImport(input: { workspaceId: string; authorId: string; zip: Buffer; dryRun: boolean }): Promise<BulkImportOutcome> {
  const workspace = await prisma.workspace.findUnique({ where: { id: input.workspaceId }, select: { id: true, name: true, timezone: true } });
  if (!workspace) return { ok: false, error: "Brand not found." };

  let files: Map<string, Buffer>;
  try {
    files = readZip(input.zip);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not read the zip." };
  }
  const manifestKey = [...files.keys()].find((key) => key === "manifest.json" || key.endsWith("/manifest.json"));
  if (!manifestKey) return { ok: false, error: "The zip has no manifest.json." };
  const root = manifestKey.slice(0, manifestKey.length - "manifest.json".length);

  let manifest: { version?: number; timezone?: string; posts?: ManifestPost[] };
  try {
    manifest = JSON.parse(files.get(manifestKey)!.toString("utf8"));
  } catch {
    return { ok: false, error: "manifest.json is not valid JSON." };
  }
  const posts = Array.isArray(manifest.posts) ? manifest.posts : [];
  if (posts.length === 0) return { ok: false, error: "manifest.json lists no posts." };
  if (posts.length > MAX_POSTS) return { ok: false, error: `Import at most ${MAX_POSTS} posts per zip.` };

  const timezone = manifest.timezone?.trim() || workspace.timezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch {
    return { ok: false, error: `Unknown timezone: ${timezone}` };
  }

  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId: workspace.id, health: { not: "DISCONNECTED" } },
    select: { id: true, platform: true, username: true, displayName: true },
  });

  // Validate every post before anything is stored, so a bad manifest changes nothing.
  type Planned = { result: BulkResult; caption: string; scheduledAt: Date; accountIds: string[]; media: { path: string; contentType: string; body: Buffer }[] };
  const planned: Planned[] = [];
  for (const [index, post] of posts.entries()) {
    const ref = (post.ref ?? "").toString().slice(0, 120) || `post ${index + 1}`;
    const scheduledLocal = (post.scheduledLocal ?? "").toString();
    const base: BulkResult = { ref, scheduledLocal, scheduledAt: null, accounts: [], files: 0, status: "error", message: "" };
    const fail = (message: string) => planned.push({ result: { ...base, message }, caption: "", scheduledAt: new Date(0), accountIds: [], media: [] });

    const caption = (post.caption ?? "").toString().trim();
    if (!caption) { fail("Caption is empty."); continue; }
    if (caption.length > 10000) { fail("Caption is too long."); continue; }

    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(scheduledLocal)) { fail("scheduledLocal must look like 2026-12-04T06:00."); continue; }
    const scheduledAt = zonedInputToUtc(scheduledLocal, timezone);
    if (Number.isNaN(scheduledAt.getTime())) { fail("Could not read the date."); continue; }
    if (scheduledAt.getTime() < Date.now() + 2 * 60_000) { fail("That time has already passed."); continue; }
    base.scheduledAt = scheduledAt.toISOString();

    const platforms = Array.isArray(post.platforms) ? post.platforms.map((item) => String(item).toUpperCase()) : [];
    if (platforms.length === 0) { fail("List at least one platform."); continue; }
    const unknown = platforms.find((item) => !PLATFORMS.has(item));
    if (unknown) { fail(`Unknown platform: ${unknown}`); continue; }
    const wanted = (post.accounts ?? []).map((item) => String(item).replace(/^@/, "").toLowerCase());
    const accountIds: string[] = [];
    const accountLabels: string[] = [];
    let accountError = "";
    for (const platform of platforms as SocialPlatform[]) {
      let matches = accounts.filter((account) => account.platform === platform);
      if (wanted.length) {
        const named = matches.filter((account) => wanted.includes(account.username.replace(/^@/, "").toLowerCase()));
        if (named.length) matches = named;
      }
      if (matches.length === 0) { accountError = `No connected ${platform} account on this brand.`; break; }
      if (matches.length > 1) { accountError = `This brand has ${matches.length} ${platform} accounts; name one under "accounts".`; break; }
      accountIds.push(matches[0].id);
      accountLabels.push(`${platform} @${matches[0].username}`);
    }
    base.accounts = accountLabels;
    if (accountError) { fail(accountError); continue; }

    const paths = Array.isArray(post.files) ? post.files.map((item) => String(item)) : [];
    if (paths.length === 0) { fail("List at least one file."); continue; }
    const media: Planned["media"] = [];
    let mediaError = "";
    for (const raw of paths) {
      const clean = cleanZipPath(raw);
      const body = clean ? files.get(root + clean) ?? files.get(clean) : undefined;
      if (!clean || !body) { mediaError = `Missing file: ${raw}`; break; }
      const contentType = contentTypeFor(clean);
      if (!contentType) { mediaError = `Unsupported file type: ${raw}`; break; }
      if (contentType.startsWith("image/") && body.length > IMAGE_MAX) { mediaError = `${raw} is over 8 MB.`; break; }
      media.push({ path: clean, contentType, body });
    }
    base.files = media.length;
    if (mediaError) { fail(mediaError); continue; }
    const videos = media.filter((item) => item.contentType.startsWith("video/"));
    if (videos.length > 1 || (videos.length && videos.length !== media.length)) { fail("Use images or one video, not both."); continue; }

    const duplicate = await prisma.post.findFirst({
      where: { workspaceId: workspace.id, scheduledAt, caption, status: { in: ["SCHEDULED", "PUBLISHING", "PUBLISHED", "PARTIAL"] } },
      select: { id: true },
    });
    if (duplicate) {
      planned.push({ result: { ...base, status: "skipped", message: "Already scheduled at this time.", postId: duplicate.id }, caption, scheduledAt, accountIds, media: [] });
      continue;
    }
    planned.push({ result: { ...base, status: "ready", message: "Ready to schedule." }, caption, scheduledAt, accountIds, media });
  }

  const hasErrors = planned.some((item) => item.result.status === "error");
  if (input.dryRun || hasErrors) {
    const results = planned.map((item) =>
      !input.dryRun && item.result.status === "ready" ? { ...item.result, message: "Not scheduled: fix the errors first." } : item.result,
    );
    return { ok: true, dryRun: input.dryRun || hasErrors, brand: workspace.name, timezone, results, counts: tally(results) };
  }

  const results: BulkResult[] = [];
  for (const item of planned) {
    if (item.result.status !== "ready") { results.push(item.result); continue; }
    const mediaIds: string[] = [];
    let error = "";
    for (const file of item.media) {
      const stored = await storeApiMedia({ workspaceId: workspace.id, filename: file.path.split("/").pop() ?? "upload", contentType: file.contentType, body: file.body });
      if (!stored.ok) { error = `${file.path}: ${stored.error}`; break; }
      mediaIds.push(stored.media.id);
    }
    if (error) { results.push({ ...item.result, status: "error", message: error }); continue; }
    const written = await writePost({
      workspaceId: workspace.id,
      authorId: input.authorId,
      caption: item.caption,
      timezone,
      scheduledAt: item.scheduledAt.toISOString(),
      intent: "schedule",
      accountIds: item.accountIds,
      mediaIds,
    });
    if (!written.ok) { results.push({ ...item.result, status: "error", message: written.error }); continue; }
    results.push({ ...item.result, status: "scheduled", message: "Scheduled.", postId: written.post?.id });
  }
  return { ok: true, dryRun: false, brand: workspace.name, timezone, results, counts: tally(results) };
}
