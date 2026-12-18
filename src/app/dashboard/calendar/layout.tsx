import { PublishTabs } from "@/components/publish-tabs";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PublishTabs />
      {children}
    </>
  );
}
