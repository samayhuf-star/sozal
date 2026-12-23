import { redirect } from "next/navigation";

import { acceptInvite } from "@/actions/team";
import { Button } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hashValue } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/invite/${token}`)}`);

  const invite = await prisma.workspaceInvite.findUnique({
    where: { tokenHash: hashValue(token) },
    include: { workspace: true },
  });
  const invalid = !invite || invite.acceptedAt || invite.expiresAt < new Date();

  return (
    <main id="main" tabIndex={-1} className="grid min-h-screen place-items-center px-6">
      <div className="w-full max-w-md space-y-4 rounded-xl bg-card p-6 border border-border shadow-card">
        <h1 className="text-xl font-semibold">Workspace invite</h1>
        {invalid ? (
          <p className="text-sm text-muted-foreground">This invite has expired or was already used.</p>
        ) : invite.email !== user.email ? (
          <p className="text-sm text-muted-foreground">Sign in as {invite.email} to join {invite.workspace.name}.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Join {invite.workspace.name} as {invite.role.toLowerCase()}.
            </p>
            <form action={async () => { "use server"; const result = await acceptInvite(token); if (result.ok) redirect("/dashboard"); }}>
              <Button type="submit">Accept invite</Button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
