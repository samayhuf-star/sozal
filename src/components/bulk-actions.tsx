"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { bulkUpdatePosts } from "@/actions/bulk-posts";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { runAction } from "@/lib/action-toast";
import { badgeFullLabel } from "@/lib/platform-badge";

export type BulkItem = { id: string; workspaceId: string };
export type BulkAccount = { id: string; workspaceId: string; platform: string; username: string };

type Panel = "reschedule" | "edit" | "schedule" | null;

type PreviewRow = { postId: string; outcome: string; reason?: string; warnings: string[] };
type Preview = { summary: { total: number; updated: number; unchanged: number; skipped: number }; results: PreviewRow[] } | null;

const field = "h-9 rounded-xl border border-input bg-background px-3 text-sm";
const chip = "inline-flex h-8 items-center rounded-full px-3 text-sm shadow-[0_0_0_1px_currentColor] disabled:opacity-50";

function words(value: string) {
  return value.split(/[\s,]+/).map((item) => item.trim()).filter(Boolean);
}

/** Sticky bar shell shared by every list that supports multi-select. */
export function StickyBulkBar({ count, children }: { count: number; children: React.ReactNode }) {
  if (count === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4" role="region" aria-label="Bulk actions">
      <div className="pointer-events-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-3xl bg-primary px-4 py-2 text-primary-foreground shadow-lg">
        <span className="text-sm font-medium" aria-live="polite">{count} selected</span>
        <div className="flex flex-wrap gap-2">{children}</div>
      </div>
    </div>
  );
}

/** Reschedule, move to draft, bulk edit and schedule drafts for the selected posts. */
export function BulkActions({ items, accounts, onDone }: { items: BulkItem[]; accounts: BulkAccount[]; onDone: () => void }) {
  const router = useRouter();
  const [panel, setPanel] = useState<Panel>(null);
  const [pending, start] = useTransition();
  const [preview, setPreview] = useState<Preview>(null);
  const [error, setError] = useState<string | null>(null);

  // reschedule
  const [mode, setMode] = useState<"shift" | "spread">("shift");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [amount, setAmount] = useState("1");
  const [unit, setUnit] = useState<"days" | "hours">("days");
  const [spreadStart, setSpreadStart] = useState("");
  const [spreadEnd, setSpreadEnd] = useState("");
  const [spacing, setSpacing] = useState("60");
  const [spacingUnit, setSpacingUnit] = useState<"minutes" | "hours" | "days">("minutes");
  // edit
  const [captionMode, setCaptionMode] = useState<"" | "append" | "prepend" | "replace">("");
  const [captionText, setCaptionText] = useState("");
  const [addTags, setAddTags] = useState("");
  const [removeTags, setRemoveTags] = useState("");
  const [addAccounts, setAddAccounts] = useState<string[]>([]);
  const [removeAccounts, setRemoveAccounts] = useState<string[]>([]);
  const [status, setStatus] = useState<"" | "DRAFT" | "SCHEDULED">("");
  // schedule drafts
  const [slotMode, setSlotMode] = useState<"slots" | "window">("slots");
  const [slots, setSlots] = useState("10:00, 18:00");
  const [startDate, setStartDate] = useState("");
  const [windowStart, setWindowStart] = useState("");
  const [windowEnd, setWindowEnd] = useState("");
  const [windowSpacing, setWindowSpacing] = useState("120");

  const ids = useMemo(() => items.map((item) => item.id), [items]);
  const brandIds = useMemo(() => new Set(items.map((item) => item.workspaceId)), [items]);
  const brandAccounts = accounts.filter((account) => brandIds.has(account.workspaceId));
  const singleBrand = brandIds.size === 1;

  function close() {
    setPanel(null);
    setPreview(null);
    setError(null);
  }

  function build(): Record<string, unknown> | string {
    if (panel === "reschedule") {
      if (mode === "shift") {
        const n = Math.trunc(Number(amount));
        if (!Number.isFinite(n) || n <= 0) return "Enter how many days or hours to shift by.";
        return { type: "shift", [unit]: n * direction };
      }
      const every = Math.trunc(Number(spacing));
      if (!spreadStart || !Number.isFinite(every) || every <= 0) return "Pick a start time and a spacing.";
      const minutes = every * (spacingUnit === "days" ? 1440 : spacingUnit === "hours" ? 60 : 1);
      return { type: "spread", start: spreadStart, ...(spreadEnd ? { end: spreadEnd } : {}), spacingMinutes: minutes };
    }
    if (panel === "schedule") {
      if (slotMode === "slots") {
        const times = words(slots);
        if (times.length === 0) return "Add at least one time of day, like 10:00.";
        return { type: "schedule_drafts", slots: times, ...(startDate ? { startDate } : {}) };
      }
      const every = Math.trunc(Number(windowSpacing));
      if (!windowStart || !Number.isFinite(every) || every <= 0) return "Pick a start time and a spacing in minutes.";
      return { type: "schedule_drafts", window: { start: windowStart, ...(windowEnd ? { end: windowEnd } : {}), spacingMinutes: every } };
    }
    // edit
    const action: Record<string, unknown> = { type: "edit" };
    if (captionMode) {
      if (!captionText.trim()) return "Write the caption text to add or use.";
      action.caption = { mode: captionMode, text: captionText };
    }
    if (words(addTags).length || words(removeTags).length) action.hashtags = { add: words(addTags), remove: words(removeTags) };
    if (addAccounts.length || removeAccounts.length) action.targets = { add: addAccounts, remove: removeAccounts };
    if (status) action.status = status;
    if (Object.keys(action).length === 1) return "Choose something to change.";
    return action;
  }

  function submit(dryRun: boolean, action?: Record<string, unknown>) {
    const built = action ?? build();
    if (typeof built === "string") {
      setError(built);
      return;
    }
    setError(null);
    start(async () => {
      const input = { postIds: ids, dryRun, action: built };
      if (dryRun) {
        const result = (await bulkUpdatePosts(input)) as { ok: boolean; error?: { message: string }; summary?: NonNullable<Preview>["summary"]; results?: PreviewRow[] };
        if (!result.ok || !result.summary || !result.results) setError(result.error?.message ?? "Could not preview that.");
        else setPreview({ summary: result.summary, results: result.results });
        return;
      }
      const result = await runAction(() => bulkUpdatePosts(input) as Promise<{ ok: boolean; error?: { message: string }; summary?: { updated: number; skipped: number } }>, {
        loading: `Updating ${ids.length} post${ids.length === 1 ? "" : "s"}…`,
        success: (res) => `${res.summary?.updated ?? 0} updated${res.summary?.skipped ? `, ${res.summary.skipped} skipped` : ""}`,
        error: "Couldn't update the posts",
      });
      if (result?.ok) {
        close();
        onDone();
        router.refresh();
      }
    });
  }

  const toDraft = () => {
    if (!window.confirm(`Move ${ids.length} post${ids.length === 1 ? "" : "s"} to draft? They are unscheduled and keep their content.`)) return;
    submit(false, { type: "to_draft" });
  };

  const toggle = (list: string[], set: (value: string[]) => void, id: string) => set(list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);

  return (
    <>
      <button type="button" disabled={pending} onClick={() => setPanel("reschedule")} className={chip}>Reschedule</button>
      <button type="button" disabled={pending} onClick={toDraft} className={chip}>Move to draft</button>
      <button type="button" disabled={pending} onClick={() => setPanel("edit")} className={chip}>Bulk edit</button>
      <button type="button" disabled={pending} onClick={() => setPanel("schedule")} className={chip}>Schedule drafts</button>

      <Dialog open={panel !== null} onOpenChange={(open) => (open ? null : close())}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{panel === "reschedule" ? "Reschedule" : panel === "edit" ? "Bulk edit" : "Schedule drafts"} · {ids.length} post{ids.length === 1 ? "" : "s"}</DialogTitle>
            <DialogDescription>
              Times use each brand&apos;s own timezone. Published or publishing posts are always skipped.
            </DialogDescription>
          </DialogHeader>

          {panel === "reschedule" ? (
            <div className="space-y-3 text-sm">
              <div className="flex gap-2" role="radiogroup" aria-label="Reschedule method">
                {(["shift", "spread"] as const).map((item) => (
                  <label key={item} className="inline-flex items-center gap-1.5">
                    <input type="radio" name="bulk-mode" checked={mode === item} onChange={() => setMode(item)} />
                    {item === "shift" ? "Shift by" : "Spread across a window"}
                  </label>
                ))}
              </div>
              {mode === "shift" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label="Direction" className={field} value={direction} onChange={(e) => setDirection(Number(e.target.value) as 1 | -1)}>
                    <option value={1}>Later by</option>
                    <option value={-1}>Earlier by</option>
                  </select>
                  <input aria-label="Amount" className={`${field} w-20`} type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
                  <select aria-label="Unit" className={field} value={unit} onChange={(e) => setUnit(e.target.value as "days" | "hours")}>
                    <option value="days">days</option>
                    <option value="hours">hours</option>
                  </select>
                </div>
              ) : (
                <div className="grid gap-2">
                  <label className="grid gap-1">First post at<input className={field} type="datetime-local" value={spreadStart} onChange={(e) => setSpreadStart(e.target.value)} /></label>
                  <label className="grid gap-1">No later than (optional)<input className={field} type="datetime-local" value={spreadEnd} onChange={(e) => setSpreadEnd(e.target.value)} /></label>
                  <div className="flex items-center gap-2">
                    <span>One every</span>
                    <input aria-label="Spacing" className={`${field} w-20`} type="number" min={1} value={spacing} onChange={(e) => setSpacing(e.target.value)} />
                    <select aria-label="Spacing unit" className={field} value={spacingUnit} onChange={(e) => setSpacingUnit(e.target.value as "minutes" | "hours" | "days")}>
                      <option value="minutes">minutes</option>
                      <option value="hours">hours</option>
                      <option value="days">days</option>
                    </select>
                  </div>
                </div>
              )}
              <p className="text-xs text-muted-foreground">Drafts stay drafts; only their date changes.</p>
            </div>
          ) : null}

          {panel === "edit" ? (
            <div className="space-y-3 text-sm">
              <fieldset className="grid gap-2">
                <legend className="font-medium">Caption</legend>
                <select aria-label="Caption change" className={field} value={captionMode} onChange={(e) => setCaptionMode(e.target.value as typeof captionMode)}>
                  <option value="">Leave as is</option>
                  <option value="append">Add to the end</option>
                  <option value="prepend">Add to the start</option>
                  <option value="replace">Replace the caption</option>
                </select>
                {captionMode ? <textarea aria-label="Caption text" className="min-h-20 rounded-xl border border-input bg-background p-3 text-sm" value={captionText} onChange={(e) => setCaptionText(e.target.value)} /> : null}
              </fieldset>
              <fieldset className="grid gap-2">
                <legend className="font-medium">Hashtags (kept within each network&apos;s limit)</legend>
                <input aria-label="Hashtags to add" placeholder="Add: #launch #tips" className={field} value={addTags} onChange={(e) => setAddTags(e.target.value)} />
                <input aria-label="Hashtags to remove" placeholder="Remove: #old" className={field} value={removeTags} onChange={(e) => setRemoveTags(e.target.value)} />
              </fieldset>
              <fieldset className="grid gap-1">
                <legend className="font-medium">Accounts</legend>
                {!singleBrand ? <p className="text-xs text-muted-foreground">You selected posts from several brands. Accounts only apply to posts of their own brand; others are skipped.</p> : null}
                {brandAccounts.length === 0 ? <p className="text-xs text-muted-foreground">No connected accounts.</p> : null}
                {brandAccounts.map((account) => (
                  <div key={account.id} className="flex flex-wrap items-center gap-3">
                    <span className="min-w-0 flex-1 truncate">{badgeFullLabel(account.platform)} @{account.username}</span>
                    <label className="inline-flex items-center gap-1"><input type="checkbox" checked={addAccounts.includes(account.id)} onChange={() => toggle(addAccounts, setAddAccounts, account.id)} /> Add</label>
                    <label className="inline-flex items-center gap-1"><input type="checkbox" checked={removeAccounts.includes(account.id)} onChange={() => toggle(removeAccounts, setRemoveAccounts, account.id)} /> Remove</label>
                  </div>
                ))}
              </fieldset>
              <label className="grid gap-1">
                <span className="font-medium">Status</span>
                <select className={field} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                  <option value="">Leave as is</option>
                  <option value="DRAFT">Draft (unschedule)</option>
                  <option value="SCHEDULED">Scheduled (needs a future date)</option>
                </select>
              </label>
            </div>
          ) : null}

          {panel === "schedule" ? (
            <div className="space-y-3 text-sm">
              <div className="flex gap-3" role="radiogroup" aria-label="Schedule method">
                <label className="inline-flex items-center gap-1.5"><input type="radio" name="slot-mode" checked={slotMode === "slots"} onChange={() => setSlotMode("slots")} /> Next free slots</label>
                <label className="inline-flex items-center gap-1.5"><input type="radio" name="slot-mode" checked={slotMode === "window"} onChange={() => setSlotMode("window")} /> A window</label>
              </div>
              {slotMode === "slots" ? (
                <div className="grid gap-2">
                  <label className="grid gap-1">Times of day<input className={field} value={slots} onChange={(e) => setSlots(e.target.value)} placeholder="10:00, 18:00" /></label>
                  <label className="grid gap-1">Start from (optional)<input className={field} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
                  <p className="text-xs text-muted-foreground">Each draft takes the next slot that no other post in its brand is using.</p>
                </div>
              ) : (
                <div className="grid gap-2">
                  <label className="grid gap-1">First post at<input className={field} type="datetime-local" value={windowStart} onChange={(e) => setWindowStart(e.target.value)} /></label>
                  <label className="grid gap-1">No later than (optional)<input className={field} type="datetime-local" value={windowEnd} onChange={(e) => setWindowEnd(e.target.value)} /></label>
                  <label className="grid gap-1">Minutes between posts<input className={field} type="number" min={1} value={windowSpacing} onChange={(e) => setWindowSpacing(e.target.value)} /></label>
                </div>
              )}
              <p className="text-xs text-muted-foreground">Only drafts with a caption and at least one account are scheduled.</p>
            </div>
          ) : null}

          {error ? <p role="alert" className="rounded-xl bg-[var(--rose-tile)] px-3 py-2 text-sm">{error}</p> : null}
          {preview ? (
            <div className="space-y-1 rounded-xl bg-secondary px-3 py-2 text-sm" aria-live="polite">
              <p className="font-medium">
                Preview: {preview.summary.updated} will change, {preview.summary.unchanged} unchanged, {preview.summary.skipped} skipped. Nothing has been saved.
              </p>
              {preview.results.filter((row) => row.outcome === "skip").slice(0, 5).map((row) => (
                <p key={row.postId} className="text-xs text-muted-foreground">Skipped: {row.reason}</p>
              ))}
              {preview.results.flatMap((row) => row.warnings).slice(0, 3).map((warning, index) => (
                <p key={index} className="text-xs text-muted-foreground">Note: {warning}</p>
              ))}
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <button type="button" className="h-9 rounded-full px-4 text-sm shadow-[0_0_0_1px_var(--border)]" onClick={close}>Cancel</button>
            <button type="button" disabled={pending} className="h-9 rounded-full px-4 text-sm shadow-[0_0_0_1px_var(--border)] disabled:opacity-50" onClick={() => submit(true)}>Preview</button>
            <button type="button" disabled={pending} className="h-9 rounded-full bg-primary px-4 text-sm text-primary-foreground disabled:opacity-50" onClick={() => submit(false)}>Apply</button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
