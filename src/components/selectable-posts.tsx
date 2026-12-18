"use client";

import { useState } from "react";

import { BulkActions, StickyBulkBar, type BulkAccount } from "@/components/bulk-actions";

export type SelectableRow = {
  id: string;
  workspaceId: string;
  title: string;
  /** false for posts the viewer can't change (view-only brand). */
  canSelect: boolean;
  cells: React.ReactNode[];
};

/** A table of posts with checkboxes, select-all-visible and the sticky bulk action bar. */
export function SelectablePostTable({ headers, rows, accounts }: { headers: string[]; rows: SelectableRow[]; accounts: BulkAccount[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const selectable = rows.filter((row) => row.canSelect);
  const picked = selectable.filter((row) => selected.includes(row.id));
  const all = selectable.length > 0 && picked.length === selectable.length;

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  return (
    <div className="pb-28">
      <div className="rounded-xl border border-border bg-card shadow-card">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-muted text-xs text-muted-foreground">
            <tr>
              <th className="w-10 px-4 py-3">
                {selectable.length > 0 ? (
                  <input
                    type="checkbox"
                    className="size-4 rounded border-input accent-primary"
                    aria-label="Select all visible posts"
                    checked={all}
                    onChange={() => setSelected(all ? [] : selectable.map((row) => row.id))}
                  />
                ) : null}
              </th>
              {headers.map((head) => (
                <th key={head} className="px-4 py-3 font-medium tracking-wide uppercase">{head}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-divider">
            {rows.map((row) => (
              <tr key={row.id} className={`transition-colors ${selected.includes(row.id) ? "bg-brand-50 hover:bg-brand-50" : "hover:bg-muted"}`}>
                <td className="px-4 py-2">
                  {row.canSelect ? (
                    <input
                      type="checkbox"
                      className="size-4 rounded border-input accent-primary"
                      aria-label={`Select: ${row.title}`}
                      checked={selected.includes(row.id)}
                      onChange={() => toggle(row.id)}
                    />
                  ) : null}
                </td>
                {row.cells.map((cell, index) => (
                  <td key={index} className="px-4 py-2">{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
      <StickyBulkBar count={picked.length} onClear={() => setSelected([])}>
        <BulkActions items={picked.map((row) => ({ id: row.id, workspaceId: row.workspaceId }))} accounts={accounts} onDone={() => setSelected([])} />
      </StickyBulkBar>
    </div>
  );
}
