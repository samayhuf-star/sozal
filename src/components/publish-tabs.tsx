import { SectionTabs } from "@/components/section-tabs";

const tabs = [
  { href: "/dashboard", label: "Queue" },
  { href: "/dashboard/calendar", label: "Calendar" },
  { href: "/dashboard/upcoming", label: "Next 30 Days" },
];

export function PublishTabs() {
  return <SectionTabs tabs={tabs} label="Publish views" />;
}
