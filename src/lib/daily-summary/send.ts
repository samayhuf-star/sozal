import "server-only";

import { prisma } from "@/lib/db";
import { loadSummaryData } from "@/lib/daily-summary/data";
import {
  SUMMARY_SETTING_KEYS,
  bdtDateKey,
  renderSummaryHtml,
  renderSummaryText,
  summarySettingsFrom,
  summarySubject,
} from "@/lib/daily-summary/format";
import { sendEmail } from "@/lib/email";

/** Read straight from the database (not the 30s cache) so the toggle/recipient are checked at send time. */
export async function getSummarySettings() {
  const rows = await prisma.appSetting.findMany({ where: { key: { in: [SUMMARY_SETTING_KEYS.enabled, SUMMARY_SETTING_KEYS.recipient] } } });
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  return summarySettingsFrom({ enabled: byKey.get(SUMMARY_SETTING_KEYS.enabled), recipient: byKey.get(SUMMARY_SETTING_KEYS.recipient) });
}

/** Build and send the summary now. `delivered` is false when no email provider is configured (dev). */
export async function sendSummaryNow(to: string, now = new Date()) {
  const data = await loadSummaryData(now);
  const result = await sendEmail({ to, subject: summarySubject(now), html: renderSummaryHtml(data), text: renderSummaryText(data) });
  return { delivered: result.delivered, posts: data.posts.length, upcoming: data.upcoming.length };
}

/**
 * Scheduled run. Idempotent per BDT date: an AppSetting row "dailySummary.sent:<date>" is claimed
 * (unique key) before sending, so a restart or a duplicate job cannot send twice. The claim is
 * released if sending fails, so a retry can still deliver.
 */
export async function runDailySummary(now = new Date()) {
  const settings = await getSummarySettings();
  if (!settings.enabled) return { sent: false as const, reason: "disabled" as const };

  const key = `${SUMMARY_SETTING_KEYS.sentPrefix}${bdtDateKey(now)}`;
  try {
    await prisma.appSetting.create({ data: { key, value: now.toISOString() } });
  } catch {
    return { sent: false as const, reason: "already-sent" as const };
  }
  try {
    const result = await sendSummaryNow(settings.recipient, now);
    return { sent: result.delivered, reason: result.delivered ? ("sent" as const) : ("no-provider" as const), posts: result.posts };
  } catch (error) {
    await prisma.appSetting.deleteMany({ where: { key } }).catch(() => undefined);
    throw error;
  }
}
