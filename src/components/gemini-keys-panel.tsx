"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type KeyView = {
  id: string;
  label: string;
  position: number;
  keyMask: string;
  enabled: boolean;
  dailyLimit: number;
  requestsToday: number;
  tokensToday: number;
  errorsToday: number;
  usagePercent: number;
  status: "active" | "standby" | "exhausted" | "disabled";
  statusLabel: string;
  exhaustedUntil: string | null;
  lastUsedAt: string | null;
  lastError: string | null;
};

type Row = {
  uid: string;
  id: string | null;
  label: string;
  apiKey: string;
  enabled: boolean;
  dailyLimit: number;
  remove: boolean;
  view: KeyView | null;
};

function errText(e: unknown): string | null {
  if (!e) return null;
  if (typeof e === "string") return e;
  if (typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return null;
}

let counter = 0;
const uid = () => `row-${Date.now()}-${counter++}`;

function toRows(keys: KeyView[]): Row[] {
  return keys.map((k) => ({ uid: k.id, id: k.id, label: k.label, apiKey: "", enabled: k.enabled, dailyLimit: k.dailyLimit, remove: false, view: k }));
}

function barColor(pct: number) {
  if (pct >= 95) return "bg-red-500";
  if (pct >= 70) return "bg-amber-500";
  return "bg-emerald-500";
}

function badgeClass(status: KeyView["status"]) {
  if (status === "active") return "bg-emerald-100 text-emerald-800";
  if (status === "standby") return "bg-secondary text-foreground";
  if (status === "exhausted") return "bg-red-100 text-red-800";
  return "bg-muted text-muted-foreground";
}

export function GeminiKeysPanel({ initialKeys }: { initialKeys: KeyView[] }) {
  const [rows, setRows] = useState<Row[]>(() => toRows(initialKeys));
  const [loaded] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/gemini-keys", { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; keys?: KeyView[]; error?: unknown };
      if (!res.ok || !json.ok) {
        setMessage(errText(json.error) ?? "Could not load Gemini keys.");
        return;
      }
      setRows((prev) => {
        const fresh = toRows(json.keys ?? []);
        // Keep unsaved new boxes the admin is still filling in.
        const drafts = prev.filter((r) => !r.id && !r.remove);
        return [...fresh, ...drafts];
      });
    } catch {
      setMessage("Could not load Gemini keys.");
    } finally {

    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => void load(), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  function update(rowUid: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.uid === rowUid ? { ...r, ...patch } : r)));
  }

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/settings/gemini-keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; keys?: KeyView[]; error?: unknown; message?: string };
      if (!res.ok || !json.ok) {
        setMessage(errText(json.error) ?? json.message ?? "Something went wrong.");
        return null;
      }
      if (json.keys) setRows(toRows(json.keys));
      return json;
    } catch {
      setMessage("Network error.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    const result = await post({
      action: "save",
      keys: rows.map((r) => ({ id: r.id, label: r.label, apiKey: r.apiKey, enabled: r.enabled, dailyLimit: r.dailyLimit, remove: r.remove })),
    });
    if (result) setMessage("Gemini keys saved.");
  }

  const visible = rows.filter((r) => !r.remove);

  return (
    <section id="gemini-keys" className="scroll-mt-20 space-y-4 rounded-xl border border-border bg-card p-4 shadow-card sm:p-5">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold tracking-[-0.02em]">Gemini API Keys (first choice)</h2>
        <p className="text-sm text-muted-foreground">
          Sozal uses Gemini first. Groq, then OpenRouter, write text when Gemini can&apos;t; their keys go in the boxes above, in Admin &gt; Integrations. Requests use Key #1 first and automatically switch to Key #2, #3, etc. when a key hits its free-tier limit.
        </p>
        <p className="text-xs text-muted-foreground">Usage is counted per free-tier quota day, which resets at midnight Pacific time. Saved keys are shown masked only.</p>
      </div>

      {!loaded ? <p className="text-sm text-muted-foreground">Loading Gemini keys…</p> : null}
      {loaded && visible.length === 0 ? <p className="text-sm text-muted-foreground">No Gemini keys yet. Click “+ Add Gemini key” to add one.</p> : null}

      <ul className="grid gap-3 md:grid-cols-2">
        {rows.map((row) => {
          if (row.remove) return null;
          const v = row.view;
          const pct = v ? v.usagePercent : 0;
          const number = visible.indexOf(row) + 1;
          return (
            <li key={row.uid} className="space-y-3 rounded-xl border border-border bg-background p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">Key #{number}</span>
                {v ? (
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${badgeClass(row.enabled ? v.status : "disabled")}`}>
                    {row.enabled ? v.statusLabel : "Disabled"}
                  </span>
                ) : (
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-xs">New — not saved</span>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                <Input aria-label={`Label for key ${number}`} value={row.label} onChange={(e) => update(row.uid, { label: e.target.value })} placeholder={`Gemini Key ${number}`} />
                <Input
                  aria-label={`Gemini API key ${number}`}
                  type="password"
                  autoComplete="off"
                  value={row.apiKey}
                  onChange={(e) => update(row.uid, { apiKey: e.target.value })}
                  placeholder={v ? `${v.keyMask} (saved — paste a new key to replace)` : "Paste Gemini API key"}
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">
                    {v ? `${v.requestsToday.toLocaleString()} / ${v.dailyLimit.toLocaleString()} reqs today` : "Usage appears after saving"}
                  </span>
                  <span className="font-semibold">{pct}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className={`h-full ${barColor(pct)}`} style={{ width: `${pct}%` }} />
                </div>
                {v?.exhaustedUntil ? (
                  <p className="text-xs text-muted-foreground">Paused until {new Date(v.exhaustedUntil).toLocaleString()} — other keys are used meanwhile.</p>
                ) : null}
                {v?.lastError ? <p className="truncate text-xs text-muted-foreground" title={v.lastError}>Last error: {v.lastError}</p> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={row.enabled} onChange={(e) => update(row.uid, { enabled: e.target.checked })} />
                  Enabled
                </label>
                <label className="flex items-center gap-1 text-xs text-muted-foreground">
                  Daily limit
                  <Input
                    type="number"
                    min={1}
                    className="h-8 w-24"
                    value={row.dailyLimit}
                    onChange={(e) => update(row.uid, { dailyLimit: Number(e.target.value) || 1 })}
                  />
                </label>
                <span className="flex-1" />
                {v ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={async () => {
                      const result = await post({ action: "test", id: v.id });
                      if (result) setMessage(`Key #${number}: ${result.message ?? (result.ok ? "OK" : "Failed")}`);
                    }}
                  >
                    Test
                  </Button>
                ) : null}
                <Button type="button" size="sm" variant="outline" onClick={() => (row.id ? update(row.uid, { remove: true }) : setRows((prev) => prev.filter((r) => r.uid !== row.uid)))}>
                  <Trash2 className="size-3.5" /> Remove
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setRows((prev) => [
              ...prev,
              { uid: uid(), id: null, label: `Gemini Key ${prev.filter((r) => !r.remove).length + 1}`, apiKey: "", enabled: true, dailyLimit: 1500, remove: false, view: null },
            ])
          }
        >
          <Plus className="size-4" /> Add Gemini key
        </Button>
        <Button type="button" onClick={() => void save()} disabled={busy}>Save Keys</Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            if (!window.confirm("Reset today's usage counters and clear cooldowns for all Gemini keys?")) return;
            const result = await post({ action: "reset" });
            if (result) setMessage("Usage reset.");
          }}
        >
          Reset usage
        </Button>
      </div>
      {message ? <p className="text-sm text-muted-foreground" role="status">{message}</p> : null}
    </section>
  );
}
