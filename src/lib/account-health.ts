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

/** login: the sign-in no longer works, reconnect it. locked: the network locked the account, its owner has to unlock it there. */
export type AccountProblem = "login" | "locked";

const LOCKED = /\baccount\b[^.]{0,40}\blocked\b/i;
const DEAD_LOGIN = [
  /^account needs to be reconnected/i,
  /\b(?:code|status|http|error)\W{0,3}401\b/i,
  /\b401\b\W{0,3}(?:unauthorized|\{)/i,
  /\bAUTHENTICATION_FAILED\b/i,
  /\binvalid_grant\b/i,
  /\b(?:invalid|expired|revoked)(?: or (?:invalid|expired|revoked))? (?:oauth |access |refresh )*token\b/i,
  /\b(?:oauth|access|refresh) token (?:is |has |was |been )*(?:invalid|expired|revoked)/i,
  /\bsession (?:is |has |was |been )*invalid/i,
];

/** Why a network refused a post, when the cause is the account and not the post (Post for Me can still say "connected"). */
export function accountProblem(reason: string | null | undefined): AccountProblem | null {
  const text = (reason ?? "").trim();
  // Post for Me refusing Sozal's own key says nothing about the account.
  if (/^post for me \d{3}\b/i.test(text)) return null;
  if (LOCKED.test(text)) return "locked";
  return DEAD_LOGIN.some((pattern) => pattern.test(text)) ? "login" : null;
}

type Flagged = { health: AccountHealth; loginFailedAt?: Date | null; loginFailedReason?: string | null };

/** The problem a network reported for this account, until a post goes through or it is connected again. */
export function currentProblem(account: Flagged): AccountProblem | null {
  if (!account.loginFailedAt || account.health === "DISCONNECTED") return null;
  return accountProblem(account.loginFailedReason) ?? "login";
}

/** One line for the Accounts page, or null when there is no problem. */
export function problemText(account: Flagged) {
  const problem = currentProblem(account);
  if (!problem) return null;
  return problem === "locked"
    ? "The network locked this account. Log in there and unlock it, then retry the post."
    : "The network refused the last post: this login is no longer valid. Reconnect it.";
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
