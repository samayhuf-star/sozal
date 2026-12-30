import type { AccountHealth } from "@prisma/client";

export function healthFromRemoteStatus(status: string | null | undefined): AccountHealth {
  const value = (status ?? "").toLowerCase().replaceAll("_", "-");
  if (!value || value === "connected" || value === "active" || value === "healthy" || value === "ok") return "HEALTHY";
  if (value.includes("expir")) return "EXPIRING";
  if (value.includes("error") || value.includes("invalid") || value.includes("fail") || value.includes("revok")) return "ERROR";
  if (value.includes("reconnect")) return "RECONNECT";
  if (value.includes("disconnect")) return "DISCONNECTED";
  return "HEALTHY";
}

export function statusDot(health: string | null): "green" | "red" | "grey" {
  if (!health) return "grey";
  return health === "HEALTHY" ? "green" : "red";
}

/** The network refused a post because the login is no longer valid (Post for Me can still say "connected"). */
export function isLoginFailure(reason: string | null | undefined) {
  return /^account needs to be reconnected/i.test((reason ?? "").trim());
}

/** What to show for an account: a login the network refuses needs reconnecting, whatever Post for Me reports. */
export function shownHealth(account: { health: AccountHealth; loginFailedAt?: Date | null }): AccountHealth {
  return account.loginFailedAt && account.health !== "DISCONNECTED" ? "RECONNECT" : account.health;
}

/** Shown on accounts that the brand's admin chose not to keep after a Facebook connect; hidden from Accounts. */
export const REMOVED_BY_YOU = "Removed by you";

/** Shown on the row a brand keeps after its account went to another brand. Scheduled posts of the old brand point at it. */
export const MOVED_TO_ANOTHER_BRAND = "Moved to another brand.";

/** Keeps "Removed by you" through a sync while the account stays disconnected, so it stays hidden. */
export function syncedHealthDetail(current: string | null | undefined, health: AccountHealth, remoteStatus: string | null | undefined) {
  return current === REMOVED_BY_YOU && health === "DISCONNECTED" ? REMOVED_BY_YOU : (remoteStatus ?? null);
}
