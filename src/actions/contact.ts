"use server";

import { APP_NAME } from "@/lib/brand";
import { SUPPORT_EMAIL } from "@/lib/site";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { consumeRateLimit } from "@/lib/limits";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function sendContact(input: { name: string; email: string; message: string }) {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const message = input.message.trim();
  if (name.length < 2 || !EMAIL.test(email) || message.length < 10) {
    return { ok: false as const, error: "Add your name, a real email, and a message of at least a sentence." };
  }
  const allowed = await consumeRateLimit(`contact:${email}`, 5, 60 * 60 * 1000);
  if (!allowed) return { ok: false as const, error: "Too many messages from this email. Try again later." };

  const to = env("CONTACT_EMAIL") ?? SUPPORT_EMAIL;
  if (!to) return { ok: false as const, error: "We could not take that message just now. Please try again shortly." };

  try {
    await sendEmail({
      to,
      subject: `${APP_NAME} contact from ${name}`,
      text: `${name} <${email}>\n\n${message}`,
      html: `<p><strong>${escapeHtml(name)}</strong> (${escapeHtml(email)})</p><p>${escapeHtml(message).replaceAll("\n", "<br/>")}</p>`,
    });
  } catch {
    return { ok: false as const, error: "We could not send that just now. Please try again shortly." };
  }
  return { ok: true as const };
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
