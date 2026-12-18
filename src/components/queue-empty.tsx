import "server-only";

import type { LucideIcon } from "lucide-react";

import { EmptyState } from "@/components/empty-state";
import { ViewAllBrandsButton } from "@/components/view-all-brands-button";
import { prisma } from "@/lib/db";

/** Posts still to go out (scheduled, handed to Post for Me, or dated drafts) on brands other than `exclude`. */
export async function upcomingOnOtherBrands(workspaceIds: string[], exclude: string[]) {
  const others = workspaceIds.filter((id) => !exclude.includes(id));
  if (others.length === 0) return 0;
  return prisma.post
    .count({
      where: {
        workspaceId: { in: others },
        dismissedAt: null,
        scheduledAt: { gt: new Date() },
        OR: [{ status: { in: ["SCHEDULED", "PUBLISHING"] } }, { status: "DRAFT", scheduledAt: { not: null } }],
      },
    })
    .catch(() => 0);
}

/**
 * Empty state that explains why a single-brand view is empty and offers to switch to All brands
 * when other brands have posts.
 */
export function ScopedEmptyState({
  icon,
  brandName,
  all,
  otherCount,
  title,
  description,
  createHref = "/dashboard/compose",
}: {
  icon?: LucideIcon;
  brandName: string;
  all: boolean;
  otherCount: number;
  title?: string;
  description?: React.ReactNode;
  createHref?: string;
}) {
  if (!all && otherCount > 0) {
    return (
      <EmptyState
        icon={icon}
        title={title ?? `No posts for ${brandName}`}
        description={
          <>
            {otherCount} post{otherCount === 1 ? " is" : "s are"} scheduled on other brands. Switch to All brands to see them, or create a post for {brandName}.
          </>
        }
        action={<ViewAllBrandsButton />}
        secondaryAction={{ label: "Create a post", href: createHref }}
      />
    );
  }
  return (
    <EmptyState
      icon={icon}
      title={title ?? (all ? "No posts on any brand yet" : `No posts for ${brandName}`)}
      description={description ?? "Posts show up here once you create or schedule them."}
      action={{ label: "Create a post", href: createHref }}
    />
  );
}
