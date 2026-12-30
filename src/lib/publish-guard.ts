/** Pure checks made just before a post is handed over (no server-only import: unit tested). */

export const OTHER_BRAND_REASON = "This account belongs to another brand now, so the post was not sent there. Pick one of this brand's accounts.";

/** True when the target's account is not one of the post's own brand: accounts can move to another brand after a post was scheduled. */
export function isOtherBrandTarget(post: { workspaceId: string }, target: { socialAccount: { workspaceId: string } }) {
  return target.socialAccount.workspaceId !== post.workspaceId;
}
