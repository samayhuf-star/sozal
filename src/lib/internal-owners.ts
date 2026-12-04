/** Owner accounts used by internal brand provisioning. Their brands are internal (no plan limits). */
export const INTERNAL_OWNER_POOL = ["internal-owner-1@sozal.pro", "internal-owner-2@sozal.pro", "internal-owner-3@sozal.pro"];

export function isInternalOwnerEmail(email: string) {
  return INTERNAL_OWNER_POOL.includes(email.trim().toLowerCase());
}
