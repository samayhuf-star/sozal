import "server-only";

import { hasRole, resolveWorkspace } from "@/lib/auth";
import { resolveYoutubeWorkspaceId } from "@/lib/youtube/channel";
import { listChannels } from "@/lib/youtube/channels";

/** Everything the channel routes need to know about the signed-in user's brands. */
export async function channelScope(userId: string) {
  const { current, scope, memberships, all } = await resolveWorkspace(userId);
  if (!current) return null;
  const scopeIds = scope.map((member) => member.workspaceId);
  const targetWorkspaceId = (await resolveYoutubeWorkspaceId(scopeIds)) ?? current.workspaceId;
  const channels = await listChannels(scope.map((member) => ({ id: member.workspaceId, name: member.workspace.name })));
  const roleOf = (workspaceId: string) => memberships.find((member) => member.workspaceId === workspaceId)?.role ?? null;
  const canManage = (workspaceId: string) => {
    const role = roleOf(workspaceId);
    return role !== null && hasRole(role, "ADMIN");
  };
  return { current, all, scopeIds, targetWorkspaceId, channels, canManage, memberships };
}
