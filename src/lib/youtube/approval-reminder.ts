import "server-only";

import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { adminEmails, appUrl } from "@/lib/env";
import { notifyUser } from "@/lib/notifications";
import { dayKey } from "@/lib/time";
import { loadPendingApprovals, type ApprovalItem } from "@/lib/youtube/approval-items";
import { APPROVAL_WINDOW_DAYS, LAST_WARNING_DAYS, isReminderHour, lastWarningItems, reminderClaimKey, warningClaimKey } from "@/lib/youtube/approval-window";

const PAGE_PATH = "/dashboard/approvals";
const DEFAULT_TZ = "Asia/Kolkata";

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function whenLabel(iso: string | null, timeZone: string) {
  if (!iso) return "no date";
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function lines(items: ApprovalItem[], timeZone: string, max = 25) {
  const shown = items.slice(0, max).map((item) => `${whenLabel(item.publishAt, timeZone)}: ${item.title}${item.course ? ` (${item.course})` : ""}`);
  if (items.length > max) shown.push(`...and ${items.length - max} more`);
  return shown;
}

async function sendBoth(user: { id: string; email: string }, input: { title: string; subject: string; intro: string; items: ApprovalItem[]; timeZone: string; severity: "info" | "warning"; dedupeKey: string }) {
  const url = appUrl() + PAGE_PATH;
  const rows = lines(input.items, input.timeZone);
  await notifyUser(user.id, {
    kind: "APPROVAL_DUE",
    severity: input.severity,
    title: input.title,
    body: rows.slice(0, 5).join("\n"),
    actionUrl: PAGE_PATH,
    actionLabel: "Approve now",
    dedupeKey: input.dedupeKey,
  });
  await sendEmail({
    to: user.email,
    subject: input.subject,
    text: `${input.intro}\n\n${rows.join("\n")}\n\nApprove: ${url}`,
    html: `<p>${esc(input.intro)}</p><ul>${rows.map((row) => `<li>${esc(row)}</li>`).join("")}</ul><p><a href="${esc(url)}">Open Approve next ${APPROVAL_WINDOW_DAYS} days</a></p>`,
  });
}

/** Creates a unique AppSetting row; false when it already exists (so a duplicate run sends nothing). */
async function claim(key: string, value: string) {
  try {
    await prisma.appSetting.create({ data: { key, value } });
    return true;
  } catch {
    return false;
  }
}

async function release(key: string) {
  await prisma.appSetting.deleteMany({ where: { key } }).catch(() => undefined);
}

/**
 * Runs every hour. For each approver whose local time is 09:00 (their first brand's timezone): one reminder listing
 * unapproved Sozal posts due in the next 10 days, and a last warning for any still unapproved within 2 days. Nothing pending = nothing sent.
 */
export async function runApprovalReminders(now = new Date()) {
  const emails = adminEmails();
  const users = await prisma.user.findMany({
    where: { suspendedAt: null, OR: [{ platformRole: "ADMIN" }, ...(emails.length ? [{ email: { in: emails } }] : [])] },
    select: { id: true, email: true, memberships: { orderBy: { createdAt: "asc" }, take: 1, select: { workspace: { select: { timezone: true } } } } },
  });
  const due = users
    .map((user) => ({ user, timeZone: user.memberships[0]?.workspace.timezone || DEFAULT_TZ }))
    .filter(({ timeZone }) => isReminderHour(now, timeZone));
  if (due.length === 0) return { users: 0, reminders: 0, warnings: 0 };

  // Plan feed slots never trigger an email or a notification, so this job does not read the feed at all.
  const pending = await loadPendingApprovals(now, { feed: false });
  if (pending.length === 0) return { users: due.length, reminders: 0, warnings: 0 };
  const urgent = lastWarningItems(pending, now) as ApprovalItem[];

  let reminders = 0;
  let warnings = 0;
  for (const { user, timeZone } of due) {
    const day = dayKey(now, timeZone);
    const key = reminderClaimKey(user.id, day);
    if (await claim(key, now.toISOString())) {
      try {
        await sendBoth(user, {
          title: `${pending.length} YouTube video${pending.length === 1 ? "" : "s"} waiting for approval`,
          subject: `Approve ${pending.length} YouTube video${pending.length === 1 ? "" : "s"} due in the next ${APPROVAL_WINDOW_DAYS} days`,
          intro: `${pending.length} video${pending.length === 1 ? " is" : "s are"} due in the next ${APPROVAL_WINDOW_DAYS} days and not approved yet. Unapproved videos are not sent.`,
          items: pending,
          timeZone,
          severity: "info",
          dedupeKey: `yt-approval:${day}`,
        });
        reminders += 1;
      } catch (error) {
        await release(key);
        throw error;
      }
    }

    const fresh: ApprovalItem[] = [];
    const claimed: string[] = [];
    for (const item of urgent) {
      const itemClaim = warningClaimKey(item.key + ":" + user.id, item.publishAt ?? "");
      if (await claim(itemClaim, now.toISOString())) {
        fresh.push(item);
        claimed.push(itemClaim);
      }
    }
    if (fresh.length > 0) {
      try {
        await sendBoth(user, {
          title: `Last warning: ${fresh.length} YouTube video${fresh.length === 1 ? "" : "s"} unapproved, due within ${LAST_WARNING_DAYS} days`,
          subject: `Last warning: ${fresh.length} unapproved YouTube video${fresh.length === 1 ? "" : "s"} due within ${LAST_WARNING_DAYS} days`,
          intro: `Still not approved, and due within ${LAST_WARNING_DAYS} days. If you do not approve them they will not go out.`,
          items: fresh,
          timeZone,
          severity: "warning",
          dedupeKey: `yt-approval-warning:${day}`,
        });
        warnings += fresh.length;
      } catch (error) {
        for (const itemClaim of claimed) await release(itemClaim);
        throw error;
      }
    }
  }
  return { users: due.length, reminders, warnings };
}
