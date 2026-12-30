import "server-only";

import { APP_NAME } from "@/lib/brand";
import { env } from "@/lib/env";

export async function sendEmail(input: { to: string; subject: string; html: string; text: string }) {
  const apiKey = env("RESEND_API_KEY");
  const from = env("EMAIL_FROM") ?? `${APP_NAME} <noreply@sozal.pro>`;

  if (!apiKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Email is not configured. Set RESEND_API_KEY and EMAIL_FROM.");
    }
    console.info(`[sozal] Email to ${input.to}\nSubject: ${input.subject}\n${input.text}`);
    return { delivered: false as const };
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    // Sent while posts are being processed: a stalled mail service must not hold them up.
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.subject,
      html: input.html,
      text: input.text,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Resend ${response.status}: ${body.slice(0, 300)}`);
  }

  return { delivered: true as const };
}

export async function sendOtpEmail(email: string, code: string) {
  const apiKey = env("RESEND_API_KEY");
  if (!apiKey) {
    if (process.env.NODE_ENV !== "production") {
      console.info(`[sozal] OTP for ${email}: ${code}`);
      return { delivered: false as const };
    }
    throw new Error("Email is not configured. Set RESEND_API_KEY.");
  }

  return sendEmail({
    to: email,
    subject: `${code} is your ${APP_NAME} code`,
    text: `Your ${APP_NAME} sign-in code is ${code}. It expires in 10 minutes.`,
    html: `<p>Your ${APP_NAME} sign-in code is <strong style="letter-spacing:0.2em">${code}</strong>.</p><p>It expires in 10 minutes. If you did not ask for it, you can ignore this email.</p>`,
  });
}
