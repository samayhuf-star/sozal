import { SectionTabs } from "@/components/section-tabs";

const tabs = [
  { href: "/dashboard/analytics", label: "Overview" },
  { href: "/dashboard/stats", label: "Detailed stats" },
];

export function AnalyticsTabs() {
  return <SectionTabs tabs={tabs} label="Analytics views" />;
}
