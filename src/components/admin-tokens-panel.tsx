"use client";

import { useState } from "react";

import { createApiTokenAction, revokeApiTokenAction } from "@/actions/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type TokenRow = {
  id: string;
  name: string;
  prefix: string;
  scope: "SUPERADMIN" | "WORKSPACE";
  workspaceName: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

type Brand = { id: string; name: string };

export function AdminTokensPanel({ tokens, brands }: { tokens: TokenRow[]; brands: Brand[] }) {
  const [message, setMessage] = useState<string | null>(null);
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [scope, setScope] = useState("SUPERADMIN");

  return (
    <div className="space-y-6">
      <form
        className="grid gap-3 rounded-2xl p-4 ring-1 ring-foreground/10 sm:grid-cols-2 lg:grid-cols-4"
        action={async (formData) => {
          const result = await createApiTokenAction(formData);
          if (!result.ok) {
            setPlaintext(null);
            setMessage(result.error);
            return;
          }
          setPlaintext(result.token.plaintext);
          setMessage("Copy this token now. It will not be shown again.");
        }}
      >
        <Input name="name" required placeholder="Token name" />
        <select
          name="scope"
          value={scope}
          onChange={(event) => setScope(event.target.value)}
          className="h-11 rounded-full border border-input bg-background px-3 text-sm"
        >
          <option value="SUPERADMIN">Superadmin (all brands)</option>
          <option value="WORKSPACE">One brand</option>
        </select>
        {scope === "WORKSPACE" ? (
          <select name="workspaceId" required className="h-11 rounded-full border border-input bg-background px-3 text-sm">
            <option value="">Choose a brand</option>
            {brands.map((brand) => (
              <option key={brand.id} value={brand.id}>{brand.name}</option>
            ))}
          </select>
        ) : <span />}
        <Button type="submit">Create token</Button>
      </form>
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      {plaintext ? (
        <p className="break-all rounded-2xl bg-card px-4 py-3 text-sm ring-1 ring-foreground/10">
          Token (shown once): <code>{plaintext}</code>
        </p>
      ) : null}
      <ul className="divide-y divide-border rounded-2xl ring-1 ring-foreground/10">
        {tokens.length === 0 ? (
          <li className="px-4 py-3 text-sm text-muted-foreground">No tokens yet.</li>
        ) : (
          tokens.map((token) => (
            <li key={token.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>
                <span className="font-medium">{token.name}</span>
                <span className="mt-1 block text-muted-foreground">
                  {token.prefix}… · {token.scope === "SUPERADMIN" ? "superadmin" : token.workspaceName ?? "workspace"}
                  {token.lastUsedAt ? ` · last used ${token.lastUsedAt}` : " · never used"}
                  {token.revokedAt ? " · revoked" : ""}
                </span>
              </span>
              {token.revokedAt ? null : (
                <form
                  action={async () => {
                    if (!window.confirm(`Revoke “${token.name}”?`)) return;
                    const result = await revokeApiTokenAction(token.id);
                    setMessage(result.ok ? "Token revoked." : result.error);
                  }}
                >
                  <Button type="submit" size="sm" variant="outline">Revoke</Button>
                </form>
              )}
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
