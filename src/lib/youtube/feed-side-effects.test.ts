/**
 * Reading the plan feeds must have no side effects: no email, no notification, no database write.
 * Runs the real page, reminder job and API routes on a recording stand-in for the database.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import { beforeEach, test } from "node:test";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The next 09:00 UTC: reminder time for a brand in UTC. */
const nineAm = new Date(Math.ceil((Date.now() - 9 * HOUR) / DAY) * DAY + 9 * HOUR);
const at = (ms: number) => new Date(nineAm.getTime() + ms);

const slot = (n: number, when: Date) => ({ day_index: n, episode_name: "feed episode " + n, course_name: "Course", episode_number: n, publish_datetime_utc: when.toISOString(), status: "Awaiting Approval", approved_by_samay: true, video_url: null });
const youtubeFeed = { schema_version: "1.0", slots: [slot(1, at(-5 * DAY)), slot(2, at(DAY)), slot(3, at(5 * DAY)), slot(4, at(20 * DAY))] };
const marketingFeed = { schema_version: "1.0", days: [{ date: "2030-01-01", items: [{ platform: "Reddit", question_title: "Q", status: "Approved" }] }] };

// ---------- recording database ----------
type Args = { where?: Record<string, unknown>; data?: Record<string, unknown>; create?: Record<string, unknown> };
const READS = new Set(["findMany", "findFirst", "findUnique", "count"]);
let writes: Array<{ call: string; args: Args }> = [];
let emails: Array<{ subject: string; text: string }> = [];
let savedPosts: Array<Record<string, unknown>> = [];
let admin = true;

const post = { id: "p1", workspaceId: "w1", title: "saved post", caption: "saved post caption", status: "SCHEDULED", scheduledAt: at(DAY + HOUR), jobId: "j1", postformePostId: null, timezone: "UTC", createdAt: new Date(), media: [] };
const account = { id: "a1", platform: "YOUTUBE", displayName: "Channel", username: "channel", disconnectedAt: null, connectedAt: new Date() };

const reads: Record<string, (args: Args) => unknown> = {
  "socialAccount.findMany": () => [{ workspaceId: "w1", workspace: { name: "Brand" } }],
  "workspace.findMany": () => [{ id: "w1", name: "Brand" }],
  "user.findMany": () => [{ id: "u1", email: "admin@example.com", memberships: [{ workspace: { timezone: "UTC" } }] }],
  "postTarget.findMany": (args) => (args.where?.status === "PUBLISHED" ? [] : savedPosts.map((row) => ({ status: "SCHEDULED", captionOverride: null, socialAccount: account, post: row }))),
  "post.findMany": (args) => savedPosts.filter((row) => (args.where?.id as { in: unknown[] }).in.includes(row.id)).map((row) => ({ ...row, ownerRating: null, targets: [{ captionOverride: null, socialAccount: account }], _count: { media: 0 }, workspace: { name: "Brand" } })),
};
const prisma = new Proxy({}, {
  get: (_db, model: string) => new Proxy({}, {
    get: (_model, method: string) => async (args: Args = {}) => {
      const call = model + "." + method;
      if (READS.has(method)) return reads[call]?.(args) ?? (method === "findMany" ? [] : method === "count" ? 0 : null);
      writes.push({ call, args });
      return {};
    },
  }),
});

const mustNotRun = (name: string) => async () => assert.fail(name + " must not run");
const stubs: Record<string, unknown> = {
  "server-only": {},
  "@/lib/db": { prisma },
  "@/lib/auth": { requireUser: async () => ({ id: "u1" }), getCurrentUser: async () => ({ id: "u1" }), userIsAdmin: () => admin, resolveWorkspace: async () => ({ scope: [{ workspaceId: "w1" }], memberships: [{ workspaceId: "w1", workspace: { name: "Brand", timezone: "UTC" } }] }) },
  "@/lib/api-auth": { requireApiAuth: async () => ({ principal: {} }), workspaceFilter: () => ({ ids: null }), jsonOk: (data: unknown) => Response.json(data), jsonError: (error: string, status: number) => Response.json({ error }, { status }), corsPreflight: () => new Response() },
  "@/lib/email": { sendEmail: async (input: { subject: string; text: string }) => void emails.push(input) },
  "@/lib/jobs/queue": { cancelPublish: mustNotRun("cancelPublish"), enqueuePublish: mustNotRun("enqueuePublish") },
  "@/lib/publishing": { schedulePostJob: mustNotRun("schedulePostJob") },
  "@/lib/youtube/full-optimize": { optimizeEverything: async () => ({ before: 10, after: 95, title: "Better title", description: "Better text", hashtags: ["one"], thumbnailUrl: null, changes: ["title"], advice: [], tags: ["tag"], cover: null }) },
  "@/components/youtube-schedule-view": { YoutubeScheduleView: () => null },
  "@/components/approvals-view": { ApprovalsView: () => null },
};
const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
const originalLoad = loader._load;
loader._load = function (request, ...rest) {
  return Object.hasOwn(stubs, request) ? stubs[request] : originalLoad.call(this, request, ...rest);
};

process.env.SCHEDULE_FEED_KEY = "test-feed-key";
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = String(input);
  if (url === "https://esamay.live/private-feeds/youtube.json") return Response.json(youtubeFeed);
  if (url === "https://esamay.live/private-feeds/marketing.json") return Response.json(marketingFeed);
  return assert.fail("unexpected request to " + url);
}) as typeof fetch;

type Item = { key: string; kind: string; title: string; decision: string; optimize: unknown };
async function openPage(): Promise<Item[]> {
  const { default: Page } = await import("@/app/dashboard/youtube-schedule/page");
  return ((await Page()) as unknown as { props: { items: Item[] } }).props.items;
}

beforeEach(() => {
  writes = [];
  emails = [];
  savedPosts = [];
  admin = true;
});

test("opening the YouTube Schedule page as admin shows the feed slots and writes nothing", async () => {
  const items = await openPage();
  assert.deepEqual(items.map((item) => [item.key, item.title, item.decision]), [1, 2, 3, 4].map((n) => ["feed:course:" + n, "feed episode " + n, "PENDING"]));
  assert.deepEqual(writes, []);
});

test("the page still optimises a post saved in Sozal, and only that post", async () => {
  savedPosts = [post];
  const items = await openPage();
  assert.equal(items.length, 5);
  const saved = writes.filter((write) => write.call === "youTubeScheduleDecision.upsert");
  assert.deepEqual(saved.map((write) => write.args.where?.slotKey), ["post:p1"]);
  assert.ok(!JSON.stringify(writes).includes("feed:"));
});

test("the reminder job sends and records nothing for feed slots", async () => {
  const { loadPendingApprovals } = await import("@/lib/youtube/approval-items");
  const { runApprovalReminders } = await import("@/lib/youtube/approval-reminder");
  // The slots are due: they are on the Approvals page, one of them inside the 2-day warning window.
  assert.deepEqual((await loadPendingApprovals(nineAm)).map((item) => item.key), ["feed:course:2", "feed:course:3"]);
  assert.deepEqual(await runApprovalReminders(nineAm), { users: 1, reminders: 0, warnings: 0 });
  assert.deepEqual(emails, []);
  assert.deepEqual(writes, []);
});

test("a post saved in Sozal still gets its reminder and last warning, without the feed slots", async () => {
  savedPosts = [post];
  const { runApprovalReminders } = await import("@/lib/youtube/approval-reminder");
  assert.deepEqual(await runApprovalReminders(nineAm), { users: 1, reminders: 1, warnings: 1 });
  assert.deepEqual(emails.map((email) => email.subject), ["Approve 1 YouTube video due in the next 10 days", "Last warning: 1 unapproved YouTube video due within 2 days"]);
  assert.equal(writes.filter((write) => write.call === "notification.create").length, 2);
  for (const email of emails) assert.match(email.text, /saved post/);
  assert.ok(!JSON.stringify([emails, writes]).includes("feed"));
});

test("every other read of either feed writes and sends nothing", async () => {
  const get = (path: string) => new Request("https://sozal.test" + path);
  const youtubeApi = await import("@/app/api/v1/schedules/youtube/route");
  const episodes = await import("@/app/api/youtube-schedule/episodes/route");
  const marketingApi = await import("@/app/api/v1/schedules/marketing/route");
  const marketing = await import("@/app/api/content-marketing/schedule/route");
  const approvals = await import("@/app/dashboard/approvals/page");
  const handlers = [youtubeApi.GET, episodes.GET, marketingApi.GET, marketing.GET] as unknown as Array<(request: Request) => Promise<Response>>;
  const bodies: string[] = [];
  for (const handler of handlers) {
    const response = await handler(get("/x?refresh=1"));
    assert.equal(response.status, 200);
    bodies.push(await response.text());
  }
  // Each one really read its feed.
  for (const body of bodies.slice(0, 2)) assert.match(body, /feed episode 1/);
  for (const body of bodies.slice(2)) assert.match(body, /Reddit/);
  await approvals.default();
  assert.deepEqual(writes, []);
  assert.deepEqual(emails, []);
});

test("pressing Optimize on a feed slot still saves the new text, and does not approve it", async () => {
  const { applyAction } = await import("@/lib/youtube/decisions");
  const results = await applyAction("u1", { action: "optimize", keys: ["feed:course:2"] });
  assert.equal(results[0].ok, true);
  const saved = writes.find((write) => write.call === "youTubeScheduleDecision.upsert");
  assert.equal(saved?.args.create?.titleOverride, "Better title");
  assert.ok(!("decision" in (saved?.args.create ?? {})));
});
