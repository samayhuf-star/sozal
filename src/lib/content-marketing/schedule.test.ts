import assert from "node:assert/strict";
import test from "node:test";

import { buildPlan } from "@/lib/content-marketing/schedule";

const feed = {
  schema_version: "1.0",
  global_status: "Paused",
  paused_reason: "Awaiting approval",
  platforms: ["Reddit", "Quora"],
  policy: { no_links_in_body_by_default: true, answers_per_day: "3-4", approval_required: true },
  apps: [{ name: "Klenzer", app_store_url: "https://apps.apple.com/x" }],
  days: [
    { date: "2026-12-22", daily_count: 0, items: [], planned_capacity: { min: 3, max: 4 }, queue_status: "Draft" },
    { date: "2026-12-21", daily_count: 2, planned_capacity: { min: 3, max: 4 }, items: [
      { platform: "Reddit", question_title: "How do I free storage?", thread_url: "https://reddit.com/r/x/1", target_app: "Klenzer", rule_check_status: "Passed", include_link: false, scheduled_time_bdt: "2026-12-21T19:00:00+06:00", status: "Paused until approved" },
      { platform: "LinkedIn", question_title: "Q2", thread_url: "javascript:alert(1)", scheduled_time_bdt: "2026-12-21T10:00:00+06:00" },
    ] },
    { date: "bad", items: [] },
  ],
};

test("plan is sorted, counted and keeps only real items", () => {
  const plan = buildPlan(feed);
  assert.deepEqual(plan.days.map((day) => day.date), ["2026-12-21", "2026-12-22"]);
  assert.equal(plan.days[0].weekday, 1);
  assert.equal(plan.totalQueued, 2);
  assert.equal(plan.days[0].items[0].platform, "LinkedIn");
  assert.equal(plan.days[0].items[0].threadUrl, null);
  assert.equal(plan.days[0].items[1].threadUrl, "https://reddit.com/r/x/1");
  assert.deepEqual(plan.platforms, ["Reddit", "Quora", "LinkedIn"]);
  assert.deepEqual(plan.byPlatform.map((p) => p.count), [1, 0, 1]);
  assert.equal(plan.days[1].plannedMax, 4);
  assert.equal(plan.globalStatus, "Paused");
});

test("odd feed shapes do not throw", () => {
  const plan = buildPlan({});
  assert.equal(plan.days.length, 0);
  assert.equal(plan.totalQueued, 0);
});
