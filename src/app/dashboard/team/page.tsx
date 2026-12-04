import { PickBrand } from "@/components/pick-brand";
import { TeamManager } from "@/components/team-manager";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";
import { prisma } from "@/lib/db";

export default async function TeamPage() {
  const user = await requireUser();
  const { current, all } = await resolveWorkspace(user.id);
  if (!current) return null;
  if (all) return <PickBrand what="A team" />;
  const [members, invites] = await Promise.all([
    prisma.workspaceMember.findMany({ where: { workspaceId: current.workspaceId }, include: { user: true }, orderBy: { createdAt: "asc" } }),
    prisma.workspaceInvite.findMany({ where: { workspaceId: current.workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } } }),
  ]);
  return (
    <TeamManager
      canInvite={hasRole(current.role, "ADMIN")}
      members={members.map((member) => ({ id: member.id, email: member.user.email, name: member.user.name, role: member.role }))}
      invites={invites.map((invite) => ({ email: invite.email, role: invite.role }))}
    />
  );
}
