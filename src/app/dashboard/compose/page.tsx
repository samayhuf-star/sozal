import { PickBrand } from "@/components/pick-brand";
import { Composer } from "@/components/composer";
import { requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { dayKey, timeInZone } from "@/lib/time";

export const metadata = { title: "Publish" };

export default async function ComposePage({ params }: { params?: Promise<{ postId: string }> }) {
  const user = await requireUser();
  const { current, all } = await resolveWorkspace(user.id);
  if (!current) return null;
  if (all) return <PickBrand what="Composing a post" />;
  const postId = params ? (await params).postId : undefined;
  const [accounts, existing] = await Promise.all([
    prisma.socialAccount.findMany({
      where: { workspaceId: current.workspaceId, health: { not: "DISCONNECTED" } },
      orderBy: { createdAt: "asc" },
    }),
    postId
      ? prisma.post.findFirst({
          where: { id: postId, workspaceId: current.workspaceId },
          include: { targets: true, media: { include: { mediaAsset: true }, orderBy: { sortOrder: "asc" } } },
        })
      : Promise.resolve(null),
  ]);

  return (
    <Composer
      timezone={current.workspace.timezone}
      accounts={accounts.map((account) => ({
        id: account.id,
        platform: account.platform,
        username: account.username,
        displayName: account.displayName,
      }))}
      post={
        existing
          ? {
              id: existing.id,
              title: existing.title,
              caption: existing.caption,
              timezone: existing.timezone,
              scheduledLocal: existing.scheduledAt ? `${dayKey(existing.scheduledAt, existing.timezone)}T${timeInZone(existing.scheduledAt, existing.timezone)}` : null,
              accountIds: existing.targets.map((target) => target.socialAccountId),
              overrides: existing.targets
                .filter((target) => target.captionOverride)
                .map((target) => ({ accountId: target.socialAccountId, caption: target.captionOverride ?? "" })),
              links: existing.targets
                .filter((target) => target.linkUrl)
                .map((target) => ({ accountId: target.socialAccountId, url: target.linkUrl ?? "" })),
              media: existing.media.map((item) => ({
                id: item.mediaAssetId,
                url: item.mediaAsset.publicUrl ?? `/api/media/file/${item.mediaAssetId}`,
                kind: item.mediaAsset.kind,
                filename: item.mediaAsset.filename,
              })),
            }
          : undefined
      }
    />
  );
}
