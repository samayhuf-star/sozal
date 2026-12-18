import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SUMMARY_CRON,
  SUMMARY_DEFAULT_RECIPIENT,
  bdtDateKey,
  computeKpis,
  formatBdt,
  isValidEmail,
  parseEnabled,
  parseRecipient,
  renderSummaryHtml,
  renderSummaryText,
  safeUrl,
  summarySettingsFrom,
  summarySubject,
  summaryWindow,
  type SummaryData,
} from "./format";

const NOW = new Date("2026-12-18T03:00:00Z"); // 9:00 AM BDT
const empty: SummaryData = { generatedAt: NOW, posts: [], upcoming: [], brands: [], attention: [] };

const full: SummaryData = {
  generatedAt: NOW,
  posts: [
    { brand: "Acme <b>", platform: "Instagram", account: "@acme", title: "Hello <script>alert(1)</script>", status: "PUBLISHED", at: new Date("2026-12-17T10:00:00Z"), url: "https://ig.com/p/1?a=1&b=2", views: 1200, likes: 34 },
    { brand: "Zed", platform: "X", account: "@zed", title: "Broken", status: "FAILED", error: "Token \"expired\" & <bad>", at: new Date("2026-12-17T12:00:00Z"), url: "https://x.com/z" },
    { brand: "Zed", platform: "X", account: "@zed", title: "Evil link", status: "PUBLISHED", at: new Date("2026-12-17T13:00:00Z"), url: "javascript:alert(1)" },
  ],
  upcoming: [{ brand: "Acme <b>", platform: "Instagram", account: "@acme", title: "Soon", at: new Date("2026-12-18T05:30:00Z") }],
  brands: [{ brand: "Acme <b>", published: 1, failed: 0, scheduled: 1, accounts: 2 }],
  attention: [{ brand: "Zed", text: "X account @zed is disconnected." }],
};

test("schedule is 9:00 AM BDT = 03:00 UTC", () => {
  assert.equal(SUMMARY_CRON, "0 3 * * *");
  assert.equal(formatBdt(NOW), "18 Dec, 9:00 AM");
});

test("window covers the previous 24h and next 24h", () => {
  const w = summaryWindow(NOW);
  assert.equal(w.start.toISOString(), "2026-12-17T03:00:00.000Z");
  assert.equal(w.end.toISOString(), NOW.toISOString());
  assert.equal(w.upcomingEnd.toISOString(), "2026-12-19T03:00:00.000Z");
  assert.equal(w.bdtDate, "2026-12-18");
});

test("BDT date rolls over at 18:00 UTC", () => {
  assert.equal(bdtDateKey(new Date("2026-12-17T17:59:59Z")), "2026-12-17");
  assert.equal(bdtDateKey(new Date("2026-12-17T18:00:00Z")), "2026-12-18");
  assert.equal(formatBdt(new Date("2026-12-31T18:30:00Z")), "1 Jan, 12:30 AM");
  assert.equal(formatBdt(new Date("2026-12-17T10:05:00Z")), "17 Dec, 4:05 PM");
});

test("subject uses the BDT date", () => {
  assert.equal(summarySubject(NOW), "Sozal daily posting summary — 2026-12-18");
});

test("settings defaults: enabled, recipient samayhuf@gmail.com", () => {
  assert.equal(parseEnabled(null), true);
  assert.equal(parseEnabled(undefined), true);
  assert.equal(parseEnabled("true"), true);
  assert.equal(parseEnabled("false"), false);
  assert.equal(parseEnabled("0"), false);
  assert.equal(parseRecipient(null), SUMMARY_DEFAULT_RECIPIENT);
  assert.equal(parseRecipient("not-an-email"), SUMMARY_DEFAULT_RECIPIENT);
  assert.equal(parseRecipient(" a@b.co "), "a@b.co");
  assert.deepEqual(summarySettingsFrom({}), { enabled: true, recipient: "samayhuf@gmail.com" });
});

test("email validation", () => {
  assert.equal(isValidEmail("samayhuf@gmail.com"), true);
  for (const bad of ["", "a", "a@b", "a b@c.com", "a@b.com, c@d.com", "<x>@y.com"]) assert.equal(isValidEmail(bad), false, bad);
});

test("KPIs", () => {
  assert.deepEqual(computeKpis(full), { published: 2, failed: 1, upcoming: 1, brands: 2 });
  assert.deepEqual(computeKpis(empty), { published: 0, failed: 0, upcoming: 0, brands: 0 });
});

test("HTML escapes user content and rejects unsafe links", () => {
  const html = renderSummaryHtml(full);
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("Acme <b>"));
  assert.ok(html.includes("Acme &lt;b&gt;"));
  assert.ok(html.includes("Hello &lt;script&gt;"));
  assert.ok(html.includes("Token &quot;expired&quot; &amp; &lt;bad&gt;"));
  assert.ok(html.includes('href="https://ig.com/p/1?a=1&amp;b=2"'));
  assert.ok(!html.includes("javascript:"));
  assert.equal(safeUrl("javascript:alert(1)"), null);
});

test("HTML has KPI labels, columns, statuses, sections and links", () => {
  const html = renderSummaryHtml(full);
  for (const s of ["Total Published", "Total Failed", "Upcoming Scheduled (next 24h)", "Brands Covered", "Brand", "Platform / Account", "Post Title / Snippet", "Status", "Time (BDT)", "Live Link", "Stats (Views / Likes)", "Published", "Failed", "1,200 views / 34 likes", "17 Dec, 4:00 PM", "Needs attention", "X account @zed is disconnected.", "https://sozal.pro/dashboard/queue", "https://sozal.pro/admin/postforme", "Published 24h", "Connected accounts"]) {
    assert.ok(html.includes(s), s);
  }
});

test("text fallback has the same facts", () => {
  const text = renderSummaryText(full);
  assert.ok(text.includes("Total Published: 2"));
  assert.ok(text.includes("Total Failed: 1"));
  assert.ok(text.includes("Failed (Token \"expired\" & <bad>)"));
  assert.ok(text.includes("https://ig.com/p/1?a=1&b=2"));
  assert.ok(text.includes("X account @zed is disconnected."));
  assert.ok(text.includes("https://sozal.pro/admin/postforme"));
  assert.ok(!text.includes("javascript:"));
});

test("empty day still renders KPIs, upcoming message and All good", () => {
  const html = renderSummaryHtml(empty);
  assert.ok(html.includes("No posts were published or failed in the last 24 hours."));
  assert.ok(html.includes("Nothing scheduled in the next 24 hours."));
  assert.ok(html.includes("All good."));
  assert.ok(html.includes("Total Published"));
  assert.ok(!html.includes("<thead>"));
  const text = renderSummaryText(empty);
  assert.ok(text.includes("No posts were published or failed in the last 24 hours."));
  assert.ok(text.includes("Total Published: 0"));
  assert.ok(text.includes("All good."));
});

test("empty day with upcoming posts lists them", () => {
  const html = renderSummaryHtml({ ...empty, upcoming: full.upcoming });
  assert.ok(html.includes("Soon"));
  assert.ok(html.includes("18 Dec, 11:30 AM"));
});
