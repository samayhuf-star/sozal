import { PickBrand } from "@/components/pick-brand";
import { SettingsHub } from "@/components/settings-hub";
import { SettingsForm } from "@/components/settings-form";
import { BrandProfileForm } from "@/components/brand-profile-form";
import { inferBrandType } from "@/lib/autopilot/brand-plan";
import { prisma } from "@/lib/db";
import { hasRole, requireUser, resolveWorkspace, userIsAdmin } from "@/lib/auth";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  const { current, all } = await resolveWorkspace(user.id);
  if (!current) return null;
  if (all) {
    return (
      <div className="space-y-6">
        <SettingsHub isAdmin={userIsAdmin(user)} />
        <PickBrand what="Business Profile" />
      </div>
    );
  }
  const connected = await prisma.socialAccount.findMany({ where: { workspaceId: current.workspaceId, disconnectedAt: null }, select: { platform: true } });
  const workspace = current.workspace;
  return (
    <div className="space-y-6">
      <SettingsHub isAdmin={userIsAdmin(user)} />
      <SettingsForm
        canEdit={hasRole(current.role, "ADMIN")}
        name={current.workspace.name}
        timezone={current.workspace.timezone}
        autopilotAutoApprove={current.workspace.autopilotAutoApprove}
        profileName={user.name ?? ""}
        email={user.email}
      />
      <div id="business-profile" className="max-w-lg scroll-mt-20">
        <BrandProfileForm
          workspaceId={current.workspaceId}
          canEdit={hasRole(current.role, "ADMIN")}
          values={{
            brandType: workspace.brandType,
            inferredType: inferBrandType({ ...workspace, connectedPlatforms: connected.map((account) => account.platform) }),
            primaryUrl: workspace.primaryUrl,
            appStoreUrl: workspace.appStoreUrl,
            playStoreUrl: workspace.playStoreUrl,
            youtubeChannelUrl: workspace.youtubeChannelUrl,
            mainVideoUrl: workspace.mainVideoUrl,
            courseUrl: workspace.courseUrl,
            bookingUrl: workspace.bookingUrl,
            brandHashtags: workspace.brandHashtags,
            tagline: workspace.tagline,
            valueProps: workspace.valueProps,
          }}
        />
      </div>
    </div>
  );
}
