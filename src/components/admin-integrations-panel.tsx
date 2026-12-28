"use client";

import { useState } from "react";

import {
  clearIntegrationAction,
  createWebhookAction,
  deleteWebhookAction,
  registerPostForMeWebhookAction,
  saveIntegrationAction,
  toggleWebhookAction,
} from "@/actions/admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Integration = { name: string; configured: boolean; source: "override" | "environment" | "unset"; masked: string | null };
type Hook = { id: string; url: string; events: string[]; enabled: boolean; workspaceId: string; workspaceName: string; maskedSecret: string };
type Brand = { id: string; name: string };

const HELP: Record<string, string> = {
  YOUTUBE_API_KEY:
    "Free: in Google Cloud Console create (or pick) a project, open APIs & Services > Library, enable \"YouTube Data API v3\", then Credentials > Create credentials > API key. Restrict the key to YouTube Data API v3. The default free quota (10,000 units/day) is far more than the Stats sync uses.",
};

const LABELS: Record<string, string> = {
  POSTFORME_API_KEY: "Post for Me API key",
  POSTFORME_WEBHOOK_SECRET: "Post for Me webhook secret",
  YOUTUBE_API_KEY: "YouTube Data API key (subscriber counts on Stats, free)",
  STRIPE_SECRET_KEY: "Stripe secret key",
  STRIPE_WEBHOOK_SECRET: "Stripe webhook secret",
  RESEND_API_KEY: "Resend API key",
  EMAIL_FROM: "Email sender",
  GEMINI_API_KEY: "Gemini API keys (managed in the Gemini API Keys panel below)",
  GROQ_API_KEY: "Groq API key (first backup when Gemini can't answer)",
  OPENROUTER_API_KEY: "OpenRouter API key (second backup, free models)",
  ANTHROPIC_API_KEY: "Claude API key (chat assistant)",
  OPENAI_API_KEY: "ChatGPT / OpenAI API key (chat assistant)",
  XAI_API_KEY: "Grok / xAI API key (chat assistant)",
  FAL_KEY: "fal.ai key (disabled — Sozal uses Gemini exclusively)",
  GOOGLE_CLIENT_ID: "Google OAuth client ID (Continue with Google on the sign-in page)",
  GOOGLE_CLIENT_SECRET: "Google OAuth client secret (Continue with Google on the sign-in page)",
};

export function AdminIntegrationsPanel({
  integrations,
  webhooks,
  brands,
}: {
  integrations: Integration[];
  webhooks: Hook[];
  brands: Brand[];
}) {
  const [message, setMessage] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);

  return (
    <div className="space-y-8">
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-[-0.02em]">Keys</h2>
        <ul className="divide-y divide-divider rounded-xl border border-border bg-card shadow-card">
          {integrations.filter((item) => item.name !== "GEMINI_API_KEY" && item.name !== "FAL_KEY").map((item) => (
            <li key={item.name} className="space-y-3 px-4 py-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{LABELS[item.name] ?? item.name}</p>
                  <p className="mt-1 text-muted-foreground">
                    {item.configured ? `${item.masked} · ${item.source}` : "Not configured"}
                  </p>
                  {HELP[item.name] ? <p className="mt-1 max-w-xl text-xs leading-5 text-muted-foreground">{HELP[item.name]}</p> : null}
                </div>
                {item.source === "override" ? (
                  <form
                    action={async () => {
                      const result = await clearIntegrationAction(item.name);
                      setMessage(result.ok ? "Override cleared. The environment value is used if one is set." : result.error);
                    }}
                  >
                    <Button type="submit" size="sm" variant="outline">Clear override</Button>
                  </form>
                ) : null}
              </div>
              <form
                className="flex flex-wrap gap-2"
                action={async (formData) => {
                  formData.set("key", item.name);
                  const result = await saveIntegrationAction(formData);
                  setMessage(result.ok ? "Saved. The new secret is stored as an admin override." : result.error);
                }}
              >
                <Input name="value" type="password" autoComplete="off" placeholder={item.configured ? "Enter a new value to replace it" : "Paste secret"} className="max-w-md" />
                <Button type="submit" size="sm" variant="outline">Save</Button>
              </form>
              {item.name === "POSTFORME_WEBHOOK_SECRET" ? (
                <form
                  action={async () => {
                    const result = await registerPostForMeWebhookAction();
                    setMessage(result.ok ? `Post for Me now sends publish status to ${result.url}. The secret is saved.` : result.error);
                  }}
                >
                  <Button type="submit" size="sm">Register webhook with Post for Me</Button>
                  <span className="ml-2 text-xs text-muted-foreground">Creates the webhook in Post for Me and saves its secret here.</span>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Secrets are never shown in full. An override takes precedence over the Railway environment variable.</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-[-0.02em]">Customer webhooks</h2>
        <form
          className="grid gap-3 rounded-xl p-4 border border-border bg-card shadow-card sm:grid-cols-2 lg:grid-cols-4"
          action={async (formData) => {
            const result = await createWebhookAction(formData);
            if (!result.ok) {
              setMessage(result.error);
              setRevealed(null);
              return;
            }
            setRevealed(result.webhook.secret);
            setMessage(`Webhook created for ${result.webhook.url}. Copy the signing secret now; it will not be shown again.`);
          }}
        >
          <select name="workspaceId" required className="h-11 rounded-full border border-input bg-card px-3 text-sm">
            <option value="">Brand</option>
            {brands.map((brand) => (
              <option key={brand.id} value={brand.id}>{brand.name}</option>
            ))}
          </select>
          <Input name="url" type="url" required placeholder="https://example.com/webhooks/sozal" className="lg:col-span-2" />
          <Input name="events" placeholder="post.published, post.failed" />
          <Button type="submit" className="sm:col-span-2 lg:col-span-4 sm:justify-self-start">Add webhook</Button>
        </form>
        {revealed ? (
          <p className="break-all rounded-xl bg-card px-4 py-3 text-sm border border-border shadow-card">
            Signing secret (shown once): <code>{revealed}</code>
          </p>
        ) : null}
        {webhooks.length === 0 ? (
          <p className="text-sm text-muted-foreground">No customer webhooks yet.</p>
        ) : (
          <ul className="divide-y divide-divider rounded-xl border border-border bg-card shadow-card">
            {webhooks.map((hook) => (
              <li key={hook.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <span>
                  <span className="font-medium">{hook.workspaceName}</span>
                  <span className="mt-1 block text-muted-foreground">
                    {hook.url} · {hook.events.join(", ") || "no events"} · {hook.maskedSecret} · {hook.enabled ? "on" : "off"}
                  </span>
                </span>
                <div className="flex gap-2">
                  <form
                    action={async () => {
                      const result = await toggleWebhookAction(hook.id, !hook.enabled);
                      setMessage(result.ok ? (hook.enabled ? "Disabled." : "Enabled.") : result.error);
                    }}
                  >
                    <Button type="submit" size="sm" variant="outline">{hook.enabled ? "Disable" : "Enable"}</Button>
                  </form>
                  <form
                    action={async () => {
                      if (!window.confirm("Delete this webhook?")) return;
                      const result = await deleteWebhookAction(hook.id);
                      setMessage(result.ok ? "Webhook deleted." : result.error);
                    }}
                  >
                    <Button type="submit" size="sm" variant="destructive">Delete</Button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
