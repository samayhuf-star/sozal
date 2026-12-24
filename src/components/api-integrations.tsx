"use client";

import { useCallback, useMemo, useState } from "react";
import { Check, Copy, ExternalLink, KeyRound, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { API_BASE_URL, API_ENDPOINT_DOCS, curlExample } from "@/lib/api-endpoints";

type TokenRow = {
  id: string;
  name: string;
  tokenPrefix: string;
  workspaceId: string | null;
  workspaceName: string | null;
  scopes: string[];
  status: "active" | "revoked" | "expired";
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

const selectClass = "w-full rounded-lg border border-input bg-card px-3 py-2 text-sm";
const cardClass = "rounded-xl border border-border bg-card p-4 shadow-card sm:p-5";

function fmt(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " BDT";
}

function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast.error("Couldn't copy. Select the text and copy it manually.");
        }
      }}
    >
      {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      {done ? "Copied" : label}
    </Button>
  );
}

const METHOD_CLASS: Record<string, string> = {
  GET: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  POST: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  PATCH: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  DELETE: "bg-red-500/10 text-red-600 dark:text-red-400",
};

const STATUS_CLASS: Record<TokenRow["status"], string> = {
  active: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  revoked: "bg-red-500/10 text-red-600 dark:text-red-400",
  expired: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
};

export function ApiIntegrations({ brands, initialTokens }: { brands: { id: string; name: string }[]; initialTokens: TokenRow[] }) {
  const [tokens, setTokens] = useState<TokenRow[] | null>(initialTokens);
  const [name, setName] = useState("");
  const [workspaceId, setWorkspaceId] = useState("all");
  const [read, setRead] = useState(true);
  const [write, setWrite] = useState(false);
  const [expiresIn, setExpiresIn] = useState("never");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ token: string; name: string } | null>(null);
  const [openCurl, setOpenCurl] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/api-tokens", { cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) setTokens(data.tokens);
    else {
      setTokens([]);
      toast.error(data?.error?.message ?? "Couldn't load API tokens.");
    }
  }, []);


  const groups = useMemo(() => {
    const map = new Map<string, typeof API_ENDPOINT_DOCS>();
    for (const doc of API_ENDPOINT_DOCS) map.set(doc.group, [...(map.get(doc.group) ?? []), doc]);
    return [...map.entries()];
  }, []);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    const scopes = [...(read ? ["read"] : []), ...(write ? ["write"] : [])];
    if (!name.trim()) return toast.error("Give the token a name.");
    if (scopes.length === 0) return toast.error("Choose at least one scope.");
    setBusy(true);
    try {
      const res = await fetch("/api/settings/api-tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, workspaceId, scopes, expiresIn }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) return toast.error(data?.error?.message ?? "Couldn't create the token.");
      setCreated({ token: data.token, name: data.apiToken.name });
      setName("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function revoke(row: TokenRow) {
    if (!window.confirm('Revoke "' + row.name + '"? Apps using this token will stop working.')) return;
    const res = await fetch("/api/settings/api-tokens/" + row.id, { method: "DELETE" });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return toast.error(data?.error?.message ?? "Couldn't revoke the token.");
    toast.success("Token revoked.");
    await load();
  }

  return (
    <section id="api-integrations" className="scroll-mt-20 space-y-4" aria-labelledby="api-integrations-heading">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary">
          <KeyRound className="size-4" strokeWidth={1.75} />
        </span>
        <div>
          <h2 id="api-integrations-heading" className="text-xl font-semibold tracking-[-0.01em]">API Integrations</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Create API tokens to link Sozal to external apps, and browse every endpoint Sozal exposes.</p>
        </div>
      </div>

      <div className={cardClass}>
        <Label className="text-xs text-muted-foreground">Base URL</Label>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <code className="rounded-lg bg-secondary px-3 py-1.5 text-sm">{API_BASE_URL}</code>
          <CopyButton value={API_BASE_URL} />
          <a href="/api/v1/openapi.json" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline">
            OpenAPI spec <ExternalLink className="size-3.5" />
          </a>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Send your token as <code>Authorization: Bearer YOUR_API_TOKEN</code> (or <code>X-API-Key: YOUR_API_TOKEN</code>).
        </p>
      </div>

      {created && (
        <div className="rounded-xl border border-primary/40 bg-primary/5 p-4 sm:p-5" role="alert">
          <p className="font-medium">Token “{created.name}” created</p>
          <p className="mt-0.5 text-sm text-muted-foreground">Save this token now — it won’t be shown again.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="max-w-full break-all rounded-lg bg-secondary px-3 py-1.5 text-sm">{created.token}</code>
            <CopyButton value={created.token} label="Copy token" />
            <Button type="button" variant="ghost" size="sm" onClick={() => setCreated(null)}>Done</Button>
          </div>
        </div>
      )}

      <form onSubmit={create} className={cardClass + " space-y-4"}>
        <h3 className="font-medium">Create New API Token</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="api-token-name">Token name</Label>
            <Input id="api-token-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Zapier, My dashboard" maxLength={80} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="api-token-brand">Brand scope</Label>
            <select id="api-token-brand" className={selectClass} value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
              <option value="all">All brands</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label>Scopes</Label>
            <div className="flex gap-4 pt-1.5 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} /> read</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} /> write</label>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="api-token-exp">Expiration</Label>
            <select id="api-token-exp" className={selectClass} value={expiresIn} onChange={(e) => setExpiresIn(e.target.value)}>
              <option value="never">Never</option>
              <option value="30d">30 days</option>
              <option value="90d">90 days</option>
              <option value="1y">1 year</option>
            </select>
          </div>
        </div>
        <Button type="submit" disabled={busy}><Plus className="size-4" />{busy ? "Creating…" : "Create token"}</Button>
      </form>

      <div className={cardClass}>
        <h3 className="font-medium">API Tokens</h3>
        {tokens === null ? (
          <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
        ) : tokens.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No API tokens yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {tokens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{t.name}</span>
                    <span className={"rounded-full px-2 py-0.5 text-[11px] font-medium capitalize " + STATUS_CLASS[t.status]}>{t.status}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    <code>{t.tokenPrefix}…</code>
                    <span>{t.scopes.join(", ")}</span>
                    <span>{t.workspaceId ? t.workspaceName ?? "One brand" : "All brands"}</span>
                    <span>Created {fmt(t.createdAt)}</span>
                    <span>Last used {fmt(t.lastUsedAt)}</span>
                    {t.expiresAt && <span>Expires {fmt(t.expiresAt)}</span>}
                  </div>
                </div>
                {t.status === "active" && (
                  <Button type="button" variant="outline" size="sm" onClick={() => revoke(t)}>Revoke</Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={cardClass}>
        <h3 className="font-medium">Exposed Endpoints</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">Replace YOUR_API_TOKEN with a token from above. Click an endpoint to see its curl example.</p>
        <div className="mt-3 space-y-4">
          {groups.map(([group, docs]) => (
            <div key={group}>
              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</h4>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {docs.map((doc) => {
                  const key = doc.method + " " + doc.path;
                  const curl = curlExample(doc);
                  const open = openCurl === key;
                  return (
                    <li key={key} className="px-3 py-2 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={"w-16 rounded px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold " + METHOD_CLASS[doc.method]}>{doc.method}</span>
                        <button type="button" className="font-mono text-[13px] hover:underline" onClick={() => setOpenCurl(open ? null : key)}>/api/v1{doc.path}</button>
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px]">{doc.scope === "none" ? "public" : doc.scope}</span>
                        <span className="ml-auto"><CopyButton value={curl} label="Copy curl" /></span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{doc.summary}</p>
                      {open && <pre className="mt-2 overflow-x-auto rounded-lg bg-secondary p-2 text-xs">{curl}</pre>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
