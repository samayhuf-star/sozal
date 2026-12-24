import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, withApi } from "@/lib/api-error";
import { readAction } from "@/lib/assistant/confirm";
import { AssistantError, availableProviders } from "@/lib/assistant/providers";
import { performAction, runAssistant } from "@/lib/assistant/run";
import { ASSISTANT_PROVIDERS, FILE_TYPES, MAX_FILES, MAX_FILE_BYTES, PROVIDER_LABELS } from "@/lib/assistant/types";
import { getCurrentUser, isSameOriginRequest } from "@/lib/auth";
import { GeminiPoolError } from "@/lib/gemini-pool";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const chat = z.object({
  provider: z.enum(ASSISTANT_PROVIDERS),
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(20_000) })).min(1).max(40),
  files: z.array(z.object({ name: z.string().max(180), mimeType: z.enum(FILE_TYPES as [string, ...string[]]), data: z.string().max(Math.ceil(MAX_FILE_BYTES / 3) * 4 + 4) })).max(MAX_FILES).default([]),
});

/** Which models have a key, so the switch only offers ones that work. */
export const GET = withApi(async () => {
  if (!(await getCurrentUser())) return apiError("UNAUTHENTICATED", "Sign in to use the assistant.");
  return NextResponse.json({ providers: await availableProviders() }, { headers: { "Cache-Control": "private, no-store" } });
});

/** Chat, or carry out a change the user confirmed. */
export const POST = withApi(async (request: Request) => {
  if (!isSameOriginRequest(request)) return apiError("FORBIDDEN", "Cross-site request blocked.");
  const user = await getCurrentUser();
  if (!user) return apiError("UNAUTHENTICATED", "Sign in to use the assistant.");
  const body: unknown = await request.json();
  const confirm = z.object({ confirm: z.string().max(40_000) }).safeParse(body);
  if (confirm.success) {
    const action = readAction(user.id, confirm.data.confirm);
    if (!action) return apiError("VALIDATION", "That confirmation has expired. Ask again.");
    return NextResponse.json({ text: await performAction(user.id, action), pending: [] });
  }
  const input = chat.parse(body);
  if (input.messages[input.messages.length - 1].role !== "user") return apiError("VALIDATION", "Write a message first.");
  if (!(await availableProviders()).includes(input.provider)) return apiError("VALIDATION", `Add a ${PROVIDER_LABELS[input.provider]} API key in Admin > Integrations to use it here.`);
  try {
    return NextResponse.json(await runAssistant({ userId: user.id, provider: input.provider, turns: input.messages, files: input.files }));
  } catch (error) {
    if (error instanceof AssistantError || error instanceof GeminiPoolError) return apiError("UPSTREAM_FAILED", error.message);
    // The Gemini pool reports Google's own errors as plain Errors with a safe, redacted message.
    if (input.provider === "gemini" && error instanceof Error && /gemini/i.test(error.message)) return apiError("UPSTREAM_FAILED", error.message.slice(0, 300));
    throw error;
  }
});
