import { AdminSettingsForm } from "@/components/admin-settings-form";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";
import { env } from "@/lib/env";
import { TRIAL_DAYS } from "@/lib/pricing";
import { getAppName, getEmailFrom, getSetting, getTagline, getTrialDays, SETTING_KEYS, signupsEnabled } from "@/lib/settings";

export default async function AdminSettingsPage() {
  const [trialDays, signups, emailFrom, appName, tagline] = await Promise.all([
    getTrialDays(),
    signupsEnabled(),
    getEmailFrom(),
    getAppName(),
    getTagline(),
  ]);
  const savedFrom = await getSetting(SETTING_KEYS.emailFrom);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-[-0.02em]">Settings</h1>
      <AdminSettingsForm
        appName={appName}
        tagline={tagline}
        emailFrom={savedFrom ?? emailFrom ?? ""}
        emailPlaceholder={env("EMAIL_FROM") ?? "Sozal <login@sozal.pro>"}
        trialDays={trialDays}
        defaultTrialDays={TRIAL_DAYS}
        signups={signups}
      />
    </div>
  );
}
