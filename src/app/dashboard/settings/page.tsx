import Link from "next/link";
import { Activity, ChevronRight } from "lucide-react";

import { PickBrand } from "@/components/pick-brand";
import { SettingsForm } from "@/components/settings-form";
import { BrandProfileForm } from "@/components/brand-profile-form";
import { inferBrandType } from "@/lib/autopilot/brand-plan";
import { prisma } from "@/lib/db";
import { hasRole, requireUser, resolveWorkspace } from "@/lib/auth";

function JobsLink() {
  return (
    <Link href="/dashboard/settings/jobs" className="flex items-center gap-3 rounded-xl bg-card px-4 py-3.5 text-sm border border-border shadow-card hover:border-border-strong">
      <span className="grid size-9 place-items-center rounded-xl bg-secondary">
        <Activity className="size-4" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">Jobs &amp; activity</span>
        <span className="block text-[12px] text-muted-foreground">Background publishing, syncs and connection checks, with retries.</span>
      </span>
      <ChevronRight className="size-4 text-muted-foreground" />
    </Link>
  );
}

export default async function SettingsPage() {
  const user = await requireUser();
  const { current, all } = await resolveWorkspace(user.id);
  if (!current) return null;
  if (all) {
    return (
      <div className="space-y-6">
        <PickBrand what="Business Profile" />
        <JobsLink />
      </div>
    );
  }
  const connected = await prisma.socialAccount.findMany({ where: { workspaceId: current.workspaceId, disconnectedAt: null }, select: { platform: true } });
  const workspace = current.workspace;
  return (
    <div className="space-y-6">
      <SettingsForm
        canEdit={hasRole(current.role, "ADMIN")}
        name={current.workspace.name}
        timezone={current.workspace.timezone}
        autopilotAutoApprove={current.workspace.autopilotAutoApprove}
        profileName={user.name ?? ""}
        email={user.email}
      />
      <div className="max-w-lg">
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
      <JobsLink />
    </div>
  );
}
