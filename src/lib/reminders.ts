import "server-only";

import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { appUrl } from "@/lib/env";
import { isReminderPlatform, platformById } from "@/lib/platforms";
import { isOtherBrandTarget } from "@/lib/publish-guard";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Who gets the reminder: the post's author, else the owner of the brand's billing account. */
async function reminderRecipient(postId: string) {
  const post = await prisma.post.findUnique({
    where: { id: postId },
    select: {
      author: { select: { email: true } },
      workspace: { select: { name: true, billingAccount: { select: { owner: { select: { email: true } } } } } },
    },
  });
  if (!post) return null;
  const email = post.author?.email ?? post.workspace.billingAccount.owner?.email ?? null;
  return email ? { email, brand: post.workspace.name } : null;
}

/**
 * Networks with no posting API (Quora). At the scheduled time, email the post to its
 * author instead of publishing it. Each target is reminded once: only SCHEDULED, PENDING
 * or FAILED targets are sent, and a sent one moves to REMINDED until it is marked posted.
 * Returns how many targets were reminded and how many failed.
 */
export async function sendDueReminders(postId: string) {
  const post = await prisma.post.findUnique({
    where: { id: postId },
    include: {
      media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } },
      targets: { include: { socialAccount: true } },
    },
  });
  if (!post) return { reminded: 0, failed: 0 };

  const targets = post.targets.filter(
    (target) =>
      isReminderPlatform(target.socialAccount.platform) &&
      !isOtherBrandTarget(post, target) &&
      target.socialAccount.health !== "DISCONNECTED" &&
      (target.status === "SCHEDULED" || target.status === "PENDING" || target.status === "FAILED"),
  );
  if (targets.length === 0) return { reminded: 0, failed: 0 };

  const recipient = await reminderRecipient(postId);
  const postUrl = `${appUrl()}/dashboard/posts/${post.id}`;
  const mediaUrls = post.media
    .map((item) => item.mediaAsset.publicUrl ?? `${appUrl()}/api/media/file/${item.mediaAssetId}`)
    .filter(Boolean);

  let reminded = 0;
  let failed = 0;
  for (const target of targets) {
    const label = platformById(target.socialAccount.platform)?.label ?? target.socialAccount.platform;
    if (!recipient) {
      await prisma.postTarget.update({
        where: { id: target.id },
        data: { status: "FAILED", failureReason: `No email to send the ${label} reminder to.` },
      });
      failed += 1;
      continue;
    }

    const text = (target.captionOverride?.trim() || post.caption).trim();
    const where = target.linkUrl
      ? `Answer this question: ${target.linkUrl}`
      : `Post it on your ${label} profile or in a Space.`;
    const subject = `Time to post on ${label} for ${recipient.brand}`;
    const textBody = [
      `Your ${label} post for ${recipient.brand} is due now. ${label} has no posting API, so Sozal sends it to you to post yourself.`,
      "",
      where,
      "",
      "Text to post:",
      text,
      ...(mediaUrls.length ? ["", "Images or video:", ...mediaUrls] : []),
      "",
      `When it's up, mark it posted in Sozal: ${postUrl}`,
    ].join("\n");
    const html = [
      `<p>Your ${escapeHtml(label)} post for <strong>${escapeHtml(recipient.brand)}</strong> is due now. ${escapeHtml(label)} has no posting API, so Sozal sends it to you to post yourself.</p>`,
      target.linkUrl
        ? `<p><a href="${escapeHtml(target.linkUrl)}">Open the question to answer</a></p>`
        : `<p>Post it on your ${escapeHtml(label)} profile or in a Space.</p>`,
      `<p style="margin-bottom:4px"><strong>Text to post</strong></p>`,
      `<pre style="white-space:pre-wrap;font-family:inherit;background:#f4f2ee;padding:12px;border-radius:8px">${escapeHtml(text)}</pre>`,
      mediaUrls.length
        ? `<p><strong>Images or video</strong><br>${mediaUrls.map((url) => `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`).join("<br>")}</p>`
        : "",
      `<p><a href="${escapeHtml(postUrl)}">Mark it posted in Sozal</a> once it's up.</p>`,
    ].join("");

    try {
      await sendEmail({ to: recipient.email, subject, text: textBody, html });
      await prisma.postTarget.update({
        where: { id: target.id },
        data: { status: "REMINDED", failureReason: null },
      });
      reminded += 1;
    } catch (error) {
      console.error("[sozal] reminder email failed", { postId, targetId: target.id, error });
      await prisma.postTarget.update({
        where: { id: target.id },
        data: { status: "FAILED", failureReason: `The ${label} reminder email did not send. Retry to send it again.` },
      });
      failed += 1;
    }
  }
  return { reminded, failed };
}
