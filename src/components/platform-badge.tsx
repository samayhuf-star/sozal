import { NetworkMark } from "@/components/network-mark";
import { badgeAriaLabel, badgeShortLabel, groupBadgeTargets, targetStatusInfo, type BadgeTarget } from "@/lib/platform-badge";
import { cn } from "@/lib/utils";

/**
 * The one platform tag used on every post: icon + short label, coloured by the target's status.
 * Pass `status` (a PostTarget status) to show per-target colour; omit it for a neutral tag.
 */
export function PlatformBadge({ platform, status, count, account, className }: { platform: string; status?: string | null; count?: number; account?: string | null; className?: string }) {
  const info = status === undefined ? null : targetStatusInfo(status);
  const label = badgeAriaLabel(platform, status) + (account ? ` (${account})` : "");
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-platform={platform}
      data-status={status ?? undefined}
      className={cn("inline-flex items-center gap-1 rounded-full border py-0.5 pr-2 pl-0.5 text-[11px] leading-none font-medium whitespace-nowrap", info?.className ?? "border-border bg-secondary text-foreground", className)}
    >
      <NetworkMark platform={platform} size="sm" />
      <span aria-hidden="true">{badgeShortLabel(platform)}</span>
      {count && count > 1 ? <span aria-hidden="true" className="text-muted-foreground">×{count}</span> : null}
    </span>
  );
}

/** A row of badges, one per network on the post. */
export function PlatformBadges({ targets, className, empty = null }: { targets: BadgeTarget[]; className?: string; empty?: React.ReactNode }) {
  const grouped = groupBadgeTargets(targets);
  if (grouped.length === 0) return <>{empty}</>;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)} role="group" aria-label="Platforms">
      {grouped.map((target) => (
        <PlatformBadge key={target.platform} platform={target.platform} status={target.status ?? "PENDING"} count={target.count} account={target.count === 1 ? target.account : null} />
      ))}
    </span>
  );
}
