"use client";

import { ErrorPanel } from "@/components/error-panel";

export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="min-h-screen px-4 py-10">
      <ErrorPanel error={error} retry={retry} />
    </main>
  );
}
