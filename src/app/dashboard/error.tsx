"use client";

import { ErrorPanel } from "@/components/error-panel";

export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorPanel error={error} retry={retry} title="Couldn't load this page" />;
}
