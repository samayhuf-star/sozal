import type { Metadata } from "next";

import { ContentMarketingCalendar } from "@/components/content-marketing-calendar";
import { requireUser } from "@/lib/auth";
import { getMergedMarketingSchedule as getContentMarketingSchedule } from "@/lib/content-marketing/local";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Content Marketing Schedule" };

export default async function ContentMarketingSchedulePage() {
  await requireUser();
  const initial = await getContentMarketingSchedule();
  return <ContentMarketingCalendar initial={initial} />;
}
