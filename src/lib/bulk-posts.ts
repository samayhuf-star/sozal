/**
 * Pure planning for bulk post changes (unit tested; no database, no clock reads).
 *
 * `planBulk` turns a validated request plus the current state of the selected posts into a list of
 * per-post plans. The executor (bulk-posts-exec.ts) applies the plans in one transaction; dry runs
 * return the plans untouched. PUBLISHED, PUBLISHING and PARTIAL posts are never changed.
 */
import { z } from "zod";

import { addHashtags, cleanTags, extractHashtags, hashtagLimit, removeHashtags } from "@/lib/hashtags";
import { PLATFORMS, isReminderPlatform } from "@/lib/platforms";
import { dayKey, shiftDayKey, timeInZone, zonedInputToUtc } from "@/lib/time";

export const BULK_MAX_POSTS = 200;
/** A schedule must be at least this far ahead (same floor the composer uses). */
export const MIN_LEAD_MS = 30_000;
const SEARCH_DAYS = 400;

/** Statuses a bulk action may change. Everything else is reported as skipped. */
export const EDITABLE_STATUSES = ["DRAFT", "SCHEDULED", "FAILED"] as const;

const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Use YYYY-MM-DDTHH:mm in the brand's timezone");
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm");
const shiftInt = (limit: number) => z.number().int().min(-limit).max(limit).optional();

const shift = z.object({
  type: z.literal("shift"),
  days: shiftInt(3650),
  hours: shiftInt(24 * 365),
  minutes: shiftInt(60 * 24 * 365),
});
const spread = z.object({
  type: z.literal("spread"),
  start: localDateTime,
  end: localDateTime.optional(),
  spacingMinutes: z.number().int().min(1).max(60 * 24 * 30),
});
const toDraft = z.object({ type: z.literal("to_draft") });
const edit = z.object({
  type: z.literal("edit"),
  caption: z.object({ mode: z.enum(["append", "prepend", "replace"]), text: z.string().min(1).max(10000) }).optional(),
  hashtags: z.object({ add: z.array(z.string().min(1).max(60)).max(30).optional(), remove: z.array(z.string().min(1).max(60)).max(30).optional() }).optional(),
  targets: z.object({ add: z.array(z.string().min(1)).max(50).optional(), remove: z.array(z.string().min(1)).max(50).optional() }).optional(),
  status: z.enum(["DRAFT", "SCHEDULED"]).optional(),
});
const scheduleDrafts = z.object({
  type: z.literal("schedule_drafts"),
  /** Next free slots: these times of day, starting at startDate (default: today). */
  slots: z.array(clock).min(1).max(12).optional(),
  startDate: localDate.optional(),
  /** Or a window: first post at start, then every spacingMinutes, none after end. */
  window: z.object({ start: localDateTime, end: localDateTime.optional(), spacingMinutes: z.number().int().min(1).max(60 * 24 * 30) }).optional(),
});

export const bulkActionSchema = z.discriminatedUnion("type", [shift, spread, toDraft, edit, scheduleDrafts]).superRefine((action, ctx) => {
  if (action.type === "shift" && !action.days && !action.hours && !action.minutes) {
    ctx.addIssue({ code: "custom", message: "Give days, hours or minutes to shift by.", path: ["days"] });
  }
  if (action.type === "edit" && !action.caption && !action.hashtags && !action.targets && !action.status) {
    ctx.addIssue({ code: "custom", message: "Nothing to change.", path: ["caption"] });
  }
  if (action.type === "edit" && action.hashtags && !action.hashtags.add?.length && !action.hashtags.remove?.length) {
    ctx.addIssue({ code: "custom", message: "Add or remove at least one hashtag.", path: ["hashtags"] });
  }
  if (action.type === "schedule_drafts" && Boolean(action.slots) === Boolean(action.window)) {
    ctx.addIssue({ code: "custom", message: "Give either slots or window.", path: ["slots"] });
  }
});

export const bulkRequestSchema = z.object({
  postIds: z.array(z.string().min(1).max(64)).min(1).max(BULK_MAX_POSTS),
  /** true: return the planned changes and write nothing. */
  dryRun: z.boolean().optional().default(false),
  action: bulkActionSchema,
});

export type BulkAction = z.infer<typeof bulkActionSchema>;
export type BulkRequest = z.infer<typeof bulkRequestSchema>;

// ---------------------------------------------------------------------------------------------

export type PlanTarget = { accountId: string; platform: string; captionOverride: string | null; status: string };

export type PlanPost = {
  id: string;
  workspaceId: string;
  status: string;
  scheduledAt: Date | null;
  createdAt: Date;
  timezone: string;
  caption: string;
  jobId: string | null;
  postformePostId: string | null;
  targets: PlanTarget[];
};

export type PlanAccount = {
  id: string;
  workspaceId: string;
  platform: string;
  health: string;
  disconnectedAt: Date | null;
  postformeAccountId: string | null;
};

export type PlanContext = {
  now: Date;
  /** Accounts of the brands the selected posts belong to. */
  accounts: PlanAccount[];
  /** Per brand: minute keys (epoch ms of the minute) already taken by other scheduled posts. */
  occupied: Map<string, Set<number>>;
};

export type PostSnapshot = { status: string; scheduledAt: string | null; caption: string; targetAccountIds: string[] };

export type PostPlan = {
  postId: string;
  workspaceId: string;
  outcome: "update" | "skip" | "unchanged";
  reason?: string;
  changes: string[];
  warnings: string[];
  before: PostSnapshot;
  after: PostSnapshot;
  /** Everything the executor writes. Only set for outcome "update". */
  write?: {
    status: string;
    scheduledAt: Date | null;
    caption: string;
    addTargets: string[];
    removeTargets: string[];
    /** New captionOverride per existing/added target account (only entries that changed). */
    overrides: Record<string, string | null>;
    cancelJob: boolean;
    enqueueJob: boolean;
    clearPostformeId: boolean;
    clearFailure: boolean;
  };
};

const iso = (date: Date | null) => (date ? date.toISOString() : null);

function snapshot(post: PlanPost): PostSnapshot {
  return { status: post.status, scheduledAt: iso(post.scheduledAt), caption: post.caption, targetAccountIds: post.targets.map((target) => target.accountId) };
}

const LIMITS = new Map<string, number>(PLATFORMS.map((platform) => [platform.id, platform.captionLimit]));

export function captionLimitFor(platform: string) {
  return LIMITS.get(platform) ?? 5000;
}

export function isPublishableAccount(account: PlanAccount) {
  if (account.disconnectedAt) return false;
  if (account.health !== "HEALTHY" && account.health !== "EXPIRING") return false;
  return Boolean(account.postformeAccountId) || isReminderPlatform(account.platform);
}

function fit(text: string, max: number) {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const window = clean.slice(0, max - 1);
  const space = window.lastIndexOf(" ");
  return `${(space > max * 0.5 ? window.slice(0, space) : window).trim()}…`;
}

/** Shift a moment by calendar days (keeping the wall-clock time in the zone) plus hours and minutes. */
export function shiftInstant(date: Date, shift: { days?: number; hours?: number; minutes?: number }, timeZone: string) {
  let result = date;
  if (shift.days) {
    const key = shiftDayKey(dayKey(date, timeZone), shift.days, timeZone);
    result = zonedInputToUtc(`${key}T${timeInZone(date, timeZone)}`, timeZone);
    // keep seconds/millis of the original
    result = new Date(result.getTime() + (date.getTime() % 60_000 + 60_000) % 60_000);
  }
  return new Date(result.getTime() + (shift.hours ?? 0) * 3_600_000 + (shift.minutes ?? 0) * 60_000);
}

function applyCaption(text: string, edit: { mode: "append" | "prepend" | "replace"; text: string }) {
  const addition = edit.text.trim();
  if (edit.mode === "replace") return addition;
  if (edit.mode === "append") return text.trim() ? `${text.trimEnd()}\n\n${addition}` : addition;
  return text.trim() ? `${addition}\n\n${text.trimStart()}` : addition;
}

function minuteKey(date: Date) {
  return Math.floor(date.getTime() / 60_000) * 60_000;
}

function sortForSpread(posts: PlanPost[]) {
  return [...posts].sort((a, b) => {
    const ta = a.scheduledAt?.getTime() ?? Number.POSITIVE_INFINITY;
    const tb = b.scheduledAt?.getTime() ?? Number.POSITIVE_INFINITY;
    return ta - tb || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);
  });
}

function skip(post: PlanPost, reason: string): PostPlan {
  const before = snapshot(post);
  return { postId: post.id, workspaceId: post.workspaceId, outcome: "skip", reason, changes: [], warnings: [], before, after: before };
}

/** Build the write for a status/date result, deriving job and cleanup flags from before/after. */
function finish(post: PlanPost, next: { status: string; scheduledAt: Date | null; caption?: string; addTargets?: string[]; removeTargets?: string[]; overrides?: Record<string, string | null> }, changes: string[], warnings: string[]): PostPlan {
  const caption = next.caption ?? post.caption;
  const addTargets = next.addTargets ?? [];
  const removeTargets = next.removeTargets ?? [];
  const overrides = next.overrides ?? {};
  const before = snapshot(post);
  const targetIds = [...post.targets.map((target) => target.accountId).filter((id) => !removeTargets.includes(id)), ...addTargets];
  const after: PostSnapshot = { status: next.status, scheduledAt: iso(next.scheduledAt), caption, targetAccountIds: targetIds };
  const changed =
    before.status !== after.status ||
    before.scheduledAt !== after.scheduledAt ||
    before.caption !== after.caption ||
    addTargets.length > 0 ||
    removeTargets.length > 0 ||
    Object.keys(overrides).length > 0 ||
    (next.status === "DRAFT" && Boolean(post.jobId));
  if (!changed) return { postId: post.id, workspaceId: post.workspaceId, outcome: "unchanged", reason: "Nothing to change.", changes: [], warnings, before, after };
  const dateChanged = before.scheduledAt !== after.scheduledAt;
  const wasQueued = post.status === "SCHEDULED";
  const nowQueued = next.status === "SCHEDULED";
  return {
    postId: post.id,
    workspaceId: post.workspaceId,
    outcome: "update",
    changes,
    warnings,
    before,
    after,
    write: {
      status: next.status,
      scheduledAt: next.scheduledAt,
      caption,
      addTargets,
      removeTargets,
      overrides,
      // A queued result re-enqueues through schedulePostJob, which replaces the old job itself.
      cancelJob: Boolean(post.jobId) && !nowQueued,
      enqueueJob: nowQueued && (dateChanged || !wasQueued || !post.jobId),
      clearPostformeId: post.status === "FAILED" && next.status !== "FAILED",
      clearFailure: nowQueued || next.status === "DRAFT",
    },
  };
}

function checkScheduleTime(post: PlanPost, when: Date, now: Date) {
  if (Number.isNaN(when.getTime())) return "That date is not valid.";
  if (when.getTime() < now.getTime() + MIN_LEAD_MS) return "The new time would be in the past (schedule at least a minute ahead).";
  if (post.targets.length === 0) return "It has no accounts to post to.";
  if (!post.caption.trim()) return "It has no caption.";
  return null;
}

// ---------------------------------------------------------------------------------------------

function planShift(post: PlanPost, action: Extract<BulkAction, { type: "shift" }>, context: PlanContext): PostPlan {
  if (!post.scheduledAt) return skip(post, "It has no date to shift. Give it a date first.");
  const when = shiftInstant(post.scheduledAt, action, post.timezone);
  const queued = post.status === "SCHEDULED" || post.status === "FAILED";
  if (queued) {
    const problem = checkScheduleTime(post, when, context.now);
    if (problem) return skip(post, problem);
  }
  const status = post.status === "FAILED" ? "SCHEDULED" : post.status;
  return finish(post, { status, scheduledAt: when }, [`Moves from ${post.scheduledAt.toISOString()} to ${when.toISOString()}.`], []);
}

/** Slots for a spread: start, start+spacing, … limited by end. Local wall time in the zone. */
export function spreadTimes(count: number, window: { start: string; end?: string; spacingMinutes: number }, timeZone: string) {
  const first = zonedInputToUtc(window.start, timeZone);
  const last = window.end ? zonedInputToUtc(window.end, timeZone) : null;
  const times: Date[] = [];
  for (let index = 0; index < count; index += 1) {
    const at = new Date(first.getTime() + index * window.spacingMinutes * 60_000);
    if (last && at.getTime() > last.getTime()) break;
    times.push(at);
  }
  return times;
}

function planSpread(posts: PlanPost[], window: { start: string; end?: string; spacingMinutes: number }, context: PlanContext, onlyDrafts: boolean): PostPlan[] {
  const plans: PostPlan[] = [];
  const eligible: PlanPost[] = [];
  for (const post of posts) {
    if (onlyDrafts && post.status !== "DRAFT") plans.push(skip(post, "Only drafts can be scheduled this way."));
    else eligible.push(post);
  }
  for (const group of groupByWorkspace(eligible)) {
    const ordered = sortForSpread(group);
    const times = spreadTimes(ordered.length, window, ordered[0].timezone);
    ordered.forEach((post, index) => {
      const when = times[index];
      if (!when) return plans.push(skip(post, "It does not fit in the chosen window at this spacing."));
      // Reschedule keeps a draft a draft; only "schedule drafts" queues it.
      const status = onlyDrafts || post.status === "FAILED" ? "SCHEDULED" : post.status;
      if (status === "SCHEDULED") {
        const problem = checkScheduleTime(post, when, context.now);
        if (problem) return plans.push(skip(post, problem));
      }
      plans.push(finish(post, { status, scheduledAt: when }, [`${status === "SCHEDULED" ? "Scheduled" : "Dated"} for ${when.toISOString()}.`], []));
    });
  }
  return plans;
}

function planSlots(posts: PlanPost[], action: Extract<BulkAction, { type: "schedule_drafts" }>, context: PlanContext): PostPlan[] {
  const plans: PostPlan[] = [];
  const drafts = posts.filter((post) => {
    if (post.status === "DRAFT") return true;
    plans.push(skip(post, "Only drafts can be scheduled this way."));
    return false;
  });
  const times = [...new Set(action.slots ?? [])].sort();
  for (const group of groupByWorkspace(drafts)) {
    const ordered = sortForSpread(group);
    const zone = ordered[0].timezone;
    const taken = new Set(context.occupied.get(ordered[0].workspaceId) ?? []);
    let day = action.startDate ?? dayKey(context.now, zone);
    let cursor = 0;
    for (const post of ordered) {
      let when: Date | null = null;
      for (let guard = 0; guard < SEARCH_DAYS * times.length && !when; guard += 1) {
        const candidate = zonedInputToUtc(`${day}T${times[cursor]}`, zone);
        cursor += 1;
        if (cursor >= times.length) {
          cursor = 0;
          day = shiftDayKey(day, 1, zone);
        }
        if (candidate.getTime() < context.now.getTime() + MIN_LEAD_MS) continue;
        if (taken.has(minuteKey(candidate))) continue;
        when = candidate;
      }
      if (!when) {
        plans.push(skip(post, "No free slot found in the next year."));
        continue;
      }
      taken.add(minuteKey(when));
      const problem = checkScheduleTime(post, when, context.now);
      if (problem) {
        plans.push(skip(post, problem));
        continue;
      }
      plans.push(finish(post, { status: "SCHEDULED", scheduledAt: when }, [`Takes the free slot ${when.toISOString()}.`], []));
    }
  }
  return plans;
}

function planToDraft(post: PlanPost): PostPlan {
  return finish(post, { status: "DRAFT", scheduledAt: null }, ["Unscheduled and kept as a draft."], []);
}

function planEdit(post: PlanPost, action: Extract<BulkAction, { type: "edit" }>, context: PlanContext): PostPlan {
  const changes: string[] = [];
  const warnings: string[] = [];
  let caption = post.caption;
  const overrides: Record<string, string | null> = {};
  const currentOverride = (target: PlanTarget) => (target.accountId in overrides ? overrides[target.accountId] : target.captionOverride);

  const accounts = new Map(context.accounts.filter((account) => account.workspaceId === post.workspaceId).map((account) => [account.id, account]));
  const existing = new Map(post.targets.map((target) => [target.accountId, target]));

  // Targets: only accounts of this brand that can publish.
  const removeTargets: string[] = [];
  const addTargets: string[] = [];
  for (const id of new Set(action.targets?.remove ?? [])) {
    if (existing.has(id)) removeTargets.push(id);
    else warnings.push(`Account ${id} was not on this post.`);
  }
  for (const id of new Set(action.targets?.add ?? [])) {
    const account = accounts.get(id);
    if (!account) return skip(post, `Account ${id} does not belong to this brand.`);
    if (!isPublishableAccount(account)) return skip(post, `Account ${id} is not connected and publishable.`);
    if (existing.has(id) && !removeTargets.includes(id)) warnings.push(`Account ${id} was already on this post.`);
    else addTargets.push(id);
  }
  if (removeTargets.length) changes.push(`Removes ${removeTargets.length} account${removeTargets.length === 1 ? "" : "s"}.`);
  if (addTargets.length) changes.push(`Adds ${addTargets.length} account${addTargets.length === 1 ? "" : "s"}.`);
  const remaining = [...post.targets.filter((target) => !removeTargets.includes(target.accountId)), ...addTargets.map((id) => ({ accountId: id, platform: accounts.get(id)!.platform, captionOverride: null, status: "PENDING" }))];

  // Caption.
  if (action.caption) {
    const next = applyCaption(caption, action.caption);
    if (next.length > 10000) return skip(post, "The caption would be too long.");
    caption = next;
    changes.push(`Caption ${action.caption.mode}.`);
    for (const target of remaining) {
      const own = currentOverride(target as PlanTarget);
      if (!own) continue;
      const limit = captionLimitFor(target.platform);
      const edited = fit(applyCaption(own, action.caption), limit);
      if (edited !== own) overrides[target.accountId] = edited;
      if (applyCaption(own, action.caption).length > limit) warnings.push(`${target.platform} caption was shortened to fit ${limit} characters.`);
    }
    for (const target of remaining) {
      if (!currentOverride(target as PlanTarget) && caption.length > captionLimitFor(target.platform)) {
        warnings.push(`The caption is longer than ${target.platform} allows (${captionLimitFor(target.platform)}). Edit it before it goes out.`);
      }
    }
  }

  // Hashtags: on the base caption and on every platform variant, within each network's limit.
  if (action.hashtags) {
    const add = cleanTags(action.hashtags.add ?? []);
    const remove = cleanTags(action.hashtags.remove ?? []);
    const apply = (text: string, max: number) => {
      let out = text;
      if (remove.length) out = removeHashtags(out, remove).text;
      if (add.length) out = addHashtags(out, add, max).text;
      return out;
    };
    const baseMax = remaining.length ? Math.max(...remaining.map((target) => hashtagLimit(target.platform))) : 15;
    const nextCaption = apply(caption, baseMax);
    if (nextCaption !== caption) {
      caption = nextCaption;
      changes.push("Hashtags updated on the caption.");
    }
    for (const target of remaining) {
      const own = currentOverride(target as PlanTarget);
      if (!own) continue;
      const edited = fit(apply(own, hashtagLimit(target.platform)), captionLimitFor(target.platform));
      if (edited !== own) {
        overrides[target.accountId] = edited;
        changes.push(`Hashtags updated for ${target.platform}.`);
      }
    }
    const skipped = add.filter((tag) => !extractHashtags(caption).some((have) => have.toLowerCase() === tag.toLowerCase()));
    if (skipped.length) warnings.push(`Not added (limit reached): ${skipped.map((tag) => `#${tag}`).join(" ")}.`);
  }

  // Status.
  let status = post.status;
  let scheduledAt = post.scheduledAt;
  if (action.status === "DRAFT") {
    status = "DRAFT";
    scheduledAt = null;
    if (post.status !== "DRAFT" || post.scheduledAt) changes.push("Moved to draft.");
  }
  if (action.status === "SCHEDULED") {
    if (!scheduledAt) return skip(post, "It has no date. Give it a date before scheduling it.");
    if (remaining.length === 0) return skip(post, "It has no accounts to post to.");
    if (!caption.trim()) return skip(post, "It has no caption.");
    const problem = checkScheduleTime({ ...post, targets: remaining as PlanTarget[], caption }, scheduledAt, context.now);
    if (problem) return skip(post, problem);
    if (post.status !== "SCHEDULED") changes.push("Scheduled on its date.");
    status = "SCHEDULED";
  }
  if ((status === "SCHEDULED" || post.status === "SCHEDULED") && action.status !== "DRAFT" && remaining.length === 0) {
    return skip(post, "A scheduled post needs at least one account.");
  }

  return finish(post, { status, scheduledAt, caption, addTargets, removeTargets, overrides }, changes, warnings);
}

function groupByWorkspace(posts: PlanPost[]) {
  const groups = new Map<string, PlanPost[]>();
  for (const post of posts) groups.set(post.workspaceId, [...(groups.get(post.workspaceId) ?? []), post]);
  return [...groups.values()];
}

/**
 * Plan a bulk action. Returns one plan per requested id, in request order:
 * ids that were not loaded (missing or not yours) are reported as skipped without saying which.
 */
export function planBulk(request: Pick<BulkRequest, "postIds" | "action">, posts: PlanPost[], context: PlanContext): PostPlan[] {
  const byId = new Map(posts.map((post) => [post.id, post]));
  const results = new Map<string, PostPlan>();
  const eligible: PlanPost[] = [];

  for (const id of new Set(request.postIds)) {
    const post = byId.get(id);
    if (!post) {
      const empty: PostSnapshot = { status: "UNKNOWN", scheduledAt: null, caption: "", targetAccountIds: [] };
      results.set(id, { postId: id, workspaceId: "", outcome: "skip", reason: "Post not found, or you can't change it.", changes: [], warnings: [], before: empty, after: empty });
    } else if (!(EDITABLE_STATUSES as readonly string[]).includes(post.status)) {
      results.set(id, skip(post, post.status === "PARTIAL" ? "Part of this post is already live. Retry it instead." : `It is ${post.status.toLowerCase()} and can't be changed.`));
    } else if (post.postformePostId && post.status !== "FAILED") {
      results.set(id, skip(post, "It was already handed to the networks."));
    } else {
      eligible.push(post);
    }
  }

  const action = request.action;
  let plans: PostPlan[];
  switch (action.type) {
    case "shift":
      plans = eligible.map((post) => planShift(post, action, context));
      break;
    case "spread":
      plans = planSpread(eligible, action, context, false);
      break;
    case "to_draft":
      plans = eligible.map(planToDraft);
      break;
    case "edit":
      plans = eligible.map((post) => planEdit(post, action, context));
      break;
    case "schedule_drafts":
      plans = action.window ? planSpread(eligible, action.window, context, true) : planSlots(eligible, action, context);
      break;
  }
  for (const plan of plans) results.set(plan.postId, plan);
  return [...new Set(request.postIds)].map((id) => results.get(id)!);
}

export function summarizePlans(plans: PostPlan[]) {
  return {
    total: plans.length,
    updated: plans.filter((plan) => plan.outcome === "update").length,
    unchanged: plans.filter((plan) => plan.outcome === "unchanged").length,
    skipped: plans.filter((plan) => plan.outcome === "skip").length,
  };
}
