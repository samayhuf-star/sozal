import assert from "node:assert/strict";
import test from "node:test";

import { addDays, appOrder, buildPlan, dhakaDate, platformGroup } from "@/lib/content-marketing/schedule";

const feed = {
  apps: [
    { id: "klenzer", name: "Klenzer AI: Storage Cleaner", short: "Klenzer AI" },
    { id: "scanwise", name: "Scanwise: QR Code Scanner", short: "Scanwise" },
    { id: "portfolio", name: "Portfolio", short: "Portfolio" },
  ],
  posting_plan: "Day 1: Klenzer r/iosapps. Day 2: Scanwise r/iosapps + AlternativeTo. Day 5: Indie Hackers portfolio post.",
  scheduler: { paused: true, max_posts_per_day_per_community: 1 },
  drafts: [
    { id: "s1", app_id: "scanwise", platform: "r/iosapps", status: "Draft Ready", title: "Scanwise" },
    { id: "k1", app_id: "klenzer", platform: "r/iosapps", status: "Needs Review", title: "Klenzer" },
    { id: "k2", app_id: "klenzer", platform: "AlternativeTo", status: "Draft Ready", title: "Klenzer alt" },
    { id: "k3", app_id: "klenzer", platform: "Product Hunt", status: "Needs Review", title: "PH" },
    { id: "d1", app_id: "klenzer", platform: "X", status: "Draft Ready", title: "dated", scheduled_for: "2026-12-22T20:00:00Z" },
  ],
};

test("date helpers", () => {
  assert.equal(dhakaDate(new Date("2026-12-20T20:00:00Z")), "2026-12-21");
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  assert.equal(platformGroup("r/SideProject"), "Reddit");
  assert.equal(platformGroup("klenzer.online SEO blog"), "Blog");
});

test("app order follows the posting plan", () => {
  const apps = feed.apps.map((a) => ({ id: a.id, name: a.name, short: a.short, appStoreUrl: null }));
  assert.deepEqual(appOrder(apps, feed.posting_plan), ["klenzer", "scanwise", "portfolio"]);
});

test("projection staggers apps, honours feed dates and holds Product Hunt", () => {
  const plan = buildPlan(feed, "2026-12-21");
  assert.equal(plan.days.length, 30);
  const find = (id: string) => plan.days.flatMap((d) => d.items).find((i) => i.id === id)!;
  assert.equal(find("k1").date, "2026-12-21");
  assert.equal(find("s1").date, "2026-12-22");
  assert.equal(find("k2").date, "2026-12-22");
  assert.equal(find("k1").dateSource, "projected");
  assert.equal(find("d1").date, "2026-12-23");
  assert.equal(find("d1").dateSource, "feed");
  assert.equal(plan.unscheduled.map((i) => i.id).join(), "k3");
  assert.equal(plan.scheduledInWindow, 4);
  assert.equal(plan.scheduler.paused, true);
});

test("bad feed shape does not throw", () => {
  const plan = buildPlan({}, "2026-12-21");
  assert.equal(plan.totalDrafts, 0);
  assert.equal(plan.days.length, 30);
});
