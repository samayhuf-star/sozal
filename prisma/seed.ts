import { mkdir, writeFile } from "fs/promises";
import path from "path";

import { PrismaClient } from "@prisma/client";

import { zonedInputToUtc } from "../src/lib/time";

const prisma = new PrismaClient();
const ZONE = "Asia/Kolkata";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR42mP8z8BQz0AEYBxVSFQAAAwCAQFeF0cAAAAASUVORK5CYII=",
  "base64",
);

function at(day: string, time: string) {
  return zonedInputToUtc(`${day}T${time}`, ZONE);
}

async function main() {
  await prisma.user.deleteMany({
    where: { email: { in: ["samay@sozal.pro", "samay@postly.dev", "asha@northwind.studio"] } },
  });

  const samay = await prisma.user.create({
    data: { email: "samay@sozal.pro", name: "Samay Vashsht" },
  });
  const asha = await prisma.user.create({
    data: { email: "asha@northwind.studio", name: "Asha Menon" },
  });

  const billing = await prisma.billingAccount.create({
    data: {
      ownerUserId: samay.id,
      plan: "TRIAL",
      status: "TRIALING",
      trialEndsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      amountCents: 0,
      currency: "usd",
    },
  });

  const workspace = await prisma.workspace.create({
    data: {
      name: "Northwind Studio",
      slug: "northwind-studio",
      timezone: ZONE,
      billingAccountId: billing.id,
      postformeExternalId: `pending-${samay.id}`,
      postsThisPeriod: 5,
      usagePeriodStart: at("2026-11-01", "00:00"),
    },
  });
  await prisma.workspace.update({
    where: { id: workspace.id },
    data: { postformeExternalId: workspace.id },
  });

  await prisma.workspaceMember.createMany({
    data: [
      { workspaceId: workspace.id, userId: samay.id, role: "OWNER" },
      { workspaceId: workspace.id, userId: asha.id, role: "EDITOR" },
    ],
  });

  await prisma.workspaceInvite.create({
    data: {
      workspaceId: workspace.id,
      email: "viewer@northwind.studio",
      role: "VIEWER",
      tokenHash: "seed-invite-not-a-login-token",
      invitedById: samay.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  const [instagram, linkedin, x, tiktok] = await Promise.all([
    prisma.socialAccount.create({
      data: { workspaceId: workspace.id, platform: "INSTAGRAM", username: "northwind", displayName: "Northwind", postformeAccountId: "mock_ig_northwind" },
    }),
    prisma.socialAccount.create({
      data: { workspaceId: workspace.id, platform: "LINKEDIN", username: "northwind-studio", displayName: "Northwind Studio", postformeAccountId: "mock_li_northwind" },
    }),
    prisma.socialAccount.create({
      data: { workspaceId: workspace.id, platform: "X", username: "northwind", displayName: "Northwind", postformeAccountId: "mock_x_northwind" },
    }),
    prisma.socialAccount.create({
      data: { workspaceId: workspace.id, platform: "TIKTOK", username: "northwind", displayName: "Northwind", postformeAccountId: "mock_tt_northwind" },
    }),
  ]);

  const asset = await prisma.mediaAsset.create({
    data: {
      workspaceId: workspace.id,
      uploadedById: samay.id,
      kind: "IMAGE",
      filename: "studio.png",
      contentType: "image/png",
      sizeBytes: PNG.length,
      storageKey: `${workspace.id}/studio.png`,
      publicUrl: null,
      status: "ready",
    },
  });
  const file = path.join(process.cwd(), "storage", "uploads", asset.storageKey);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, PNG);

  const publishedMonday = await prisma.post.create({
    data: {
      workspaceId: workspace.id,
      authorId: samay.id,
      caption: "Monday studio notes: one caption, four networks.",
      status: "PUBLISHED",
      timezone: ZONE,
      scheduledAt: at("2026-11-23", "10:30"),
      publishedAt: at("2026-11-23", "10:30"),
      countedAt: at("2026-11-23", "10:00"),
      targets: {
        create: [
          { socialAccountId: instagram.id, status: "PUBLISHED", likes: 42, comments: 6, views: 810, shares: 3 },
          { socialAccountId: linkedin.id, status: "PUBLISHED", likes: 18, comments: 4, views: 240, shares: 2 },
        ],
      },
      media: { create: [{ mediaAssetId: asset.id, sortOrder: 0 }] },
    },
  });

  await prisma.post.create({
    data: {
      workspaceId: workspace.id,
      authorId: asha.id,
      caption: "Tuesday: the carousel draft that shipped.",
      status: "PUBLISHED",
      timezone: ZONE,
      scheduledAt: at("2026-11-24", "14:00"),
      publishedAt: at("2026-11-24", "14:00"),
      countedAt: at("2026-11-24", "13:00"),
      targets: {
        create: [{ socialAccountId: tiktok.id, status: "PUBLISHED", likes: 90, comments: 11, views: 4200, shares: 15 }],
      },
    },
  });

  await prisma.post.create({
    data: {
      workspaceId: workspace.id,
      authorId: samay.id,
      caption: "Wednesday: the network rejected this one.",
      status: "FAILED",
      timezone: ZONE,
      scheduledAt: at("2026-11-25", "09:15"),
      countedAt: at("2026-11-25", "09:00"),
      failureReason: "The network rejected the post. Retry from the post page.",
      targets: {
        create: [{ socialAccountId: x.id, status: "FAILED", failureReason: "The network rejected the post." }],
      },
    },
  });

  await prisma.post.create({
    data: {
      workspaceId: workspace.id,
      authorId: samay.id,
      caption: "Thursday: a scheduled look at the week ahead.",
      status: "SCHEDULED",
      timezone: ZONE,
      scheduledAt: at("2026-11-26", "11:00"),
      countedAt: at("2026-11-25", "18:00"),
      targets: {
        create: [
          { socialAccountId: instagram.id, status: "SCHEDULED" },
          { socialAccountId: x.id, status: "SCHEDULED", captionOverride: "Thursday, shorter for X." },
        ],
      },
    },
  });

  await prisma.post.create({
    data: {
      workspaceId: workspace.id,
      authorId: asha.id,
      caption: "Friday office hours, live from the studio.",
      status: "SCHEDULED",
      timezone: ZONE,
      scheduledAt: at("2026-11-27", "16:30"),
      countedAt: at("2026-11-25", "18:05"),
      targets: { create: [{ socialAccountId: linkedin.id, status: "SCHEDULED" }] },
    },
  });

  await prisma.post.create({
    data: {
      workspaceId: workspace.id,
      authorId: samay.id,
      caption: "Saturday draft. Not on the calendar clock yet.",
      status: "DRAFT",
      timezone: ZONE,
      scheduledAt: at("2026-11-28", "12:00"),
      targets: { create: [{ socialAccountId: instagram.id, status: "PENDING" }] },
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId: samay.id,
      action: "workspace.seed",
      entityType: "workspace",
      entityId: workspace.id,
      metadata: { name: workspace.name, samplePostId: publishedMonday.id },
    },
  });

  console.log("Seeded Northwind Studio for samay@sozal.pro");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
