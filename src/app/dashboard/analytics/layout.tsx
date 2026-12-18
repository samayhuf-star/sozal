import { AnalyticsTabs } from "@/components/analytics-tabs";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AnalyticsTabs />
      {children}
    </>
  );
}
