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

/** Shown on accounts that the brand's admin chose not to keep after a Facebook connect; hidden from Accounts. */
export const REMOVED_BY_YOU = "Removed by you";

/** Keeps "Removed by you" through a sync while the account stays disconnected, so it stays hidden. */
export function syncedHealthDetail(current: string | null | undefined, health: AccountHealth, remoteStatus: string | null | undefined) {
  return current === REMOVED_BY_YOU && health === "DISCONNECTED" ? REMOVED_BY_YOU : (remoteStatus ?? null);
}
