"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";

type Brand = { id: string; name: string; timezone: string };
type Result = {
  ref: string;
  scheduledLocal: string;
  accounts: string[];
  files: number;
  status: "ready" | "scheduled" | "skipped" | "error";
  message: string;
};
type Outcome = { dryRun: boolean; brand: string; timezone: string; results: Result[]; counts: Record<Result["status"], number> };

export function AdminBulkImportPanel({ brands }: { brands: Brand[] }) {
  const [brandId, setBrandId] = useState(brands[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<"check" | "schedule" | null>(null);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  async function send(dryRun: boolean) {
    if (!file || !brandId) return;
    setBusy(dryRun ? "check" : "schedule");
    setError("");
    try {
      const body = new FormData();
      body.set("brandId", brandId);
      body.set("dryRun", dryRun ? "true" : "false");
      body.set("zip", file);
      const response = await fetch("/api/admin/bulk-import", { method: "POST", body });
      const data = await response.json().catch(() => ({ error: `Upload failed (${response.status}).` }));
      if (!response.ok) {
        setError(data.error ?? `Upload failed (${response.status}).`);
        setOutcome(null);
      } else {
        setOutcome(data as Outcome);
      }
    } catch {
      setError("Upload failed. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  const canSchedule = Boolean(outcome && outcome.dryRun && outcome.counts.error === 0 && outcome.counts.ready > 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 rounded-lg border border-border p-4 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">Brand</span>
          <select
            className="h-9 w-full rounded-md border border-border bg-background px-2"
            value={brandId}
            onChange={(event) => { setBrandId(event.target.value); setOutcome(null); }}
          >
            {brands.map((brand) => (
              <option key={brand.id} value={brand.id}>{brand.name} ({brand.timezone})</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">Zip file</span>
          <input
            className="block w-full text-sm"
            type="file"
            accept=".zip,application/zip"
            onChange={(event) => { setFile(event.target.files?.[0] ?? null); setOutcome(null); }}
          />
        </label>
        <div className="flex gap-2 sm:col-span-2">
          <Button type="button" variant="outline" disabled={!file || !brandId || busy !== null} onClick={() => send(true)}>
            {busy === "check" ? "Checking…" : "Check zip"}
          </Button>
          <Button type="button" disabled={!canSchedule || busy !== null} onClick={() => send(false)}>
            {busy === "schedule" ? "Scheduling…" : `Schedule ${outcome?.counts.ready ?? 0} posts`}
          </Button>
        </div>
        {error ? <p className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
      </div>

      {outcome ? (
        <div className="space-y-3">
          <p className="text-sm">
            {outcome.dryRun ? "Check" : "Import"} for <strong>{outcome.brand}</strong> ({outcome.timezone}):{" "}
            {outcome.counts.scheduled} scheduled, {outcome.counts.ready} ready, {outcome.counts.skipped} skipped, {outcome.counts.error} with errors.
          </p>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-normal">Post</th>
                  <th className="px-3 py-2 font-normal">When</th>
                  <th className="px-3 py-2 font-normal">Accounts</th>
                  <th className="px-3 py-2 font-normal">Files</th>
                  <th className="px-3 py-2 font-normal">Result</th>
                </tr>
              </thead>
              <tbody>
                {outcome.results.map((row, index) => (
                  <tr key={`${row.ref}-${index}`} className="border-t border-border">
                    <td className="px-3 py-2">{row.ref}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{row.scheduledLocal.replace("T", " ")}</td>
                    <td className="px-3 py-2">{row.accounts.join(", ")}</td>
                    <td className="px-3 py-2">{row.files}</td>
                    <td className={`px-3 py-2 ${row.status === "error" ? "text-destructive" : ""}`}>{row.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
