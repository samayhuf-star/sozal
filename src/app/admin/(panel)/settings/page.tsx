import { DailySummarySettings } from "@/components/daily-summary-settings";
import { SUMMARY_SEND_TIME_LABEL } from "@/lib/daily-summary/format";
import { getSummarySettings } from "@/lib/daily-summary/send";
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
  const summary = await getSummarySettings();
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
      <DailySummarySettings enabled={summary.enabled} recipient={summary.recipient} sendTime={SUMMARY_SEND_TIME_LABEL} />
    </div>
  );
}
