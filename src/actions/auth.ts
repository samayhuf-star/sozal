"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/db";
import { sendOtpEmail } from "@/lib/email";
import { isEmailAllowed, NOT_ALLOWED_MESSAGE } from "@/lib/allowlist";
import { signupsEnabled } from "@/lib/settings";
import { consumeRateLimit, isRateLimited } from "@/lib/limits";
import { ADMIN_LOGIN_ERROR, authenticateAdminPassword } from "@/lib/auth/admin-password-login";
import { NOT_ADMIN_MESSAGE } from "@/lib/login-errors";
import {
  clearSessionCookie,
  hashValue,
  userIsAdmin,
  newOtpCode,
  newToken,
  safeEqual,
  setSessionCookie,
} from "@/lib/auth";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanEmail(value: string) {
  return value.trim().toLowerCase();
}

function safeNext(value: string | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/dashboard/today";
  return value;
}

async function clientIp() {
  const headerStore = await headers();
  return headerStore.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export async function requestOtp(emailInput: string) {
  const email = cleanEmail(emailInput);
  if (!EMAIL.test(email)) return { ok: false as const, error: "Enter a valid email address." };

  // Hard allowlist: no code is generated or sent to anyone else.
  if (!isEmailAllowed(email)) return { ok: false as const, error: NOT_ALLOWED_MESSAGE };

  const ip = await clientIp();
  const emailAllowed = await consumeRateLimit(`otp:email:${email}`, 5, 15 * 60 * 1000);
  const ipAllowed = await consumeRateLimit(`otp:ip:${ip}`, 20, 60 * 60 * 1000);
  if (!emailAllowed || !ipAllowed) {
    return { ok: false as const, error: "Too many codes. Wait a few minutes and try again." };
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing?.suspendedAt) {
    return { ok: false as const, error: "This account is suspended." };
  }
  if (!existing && !(await signupsEnabled())) {
    return { ok: false as const, error: "New signups are turned off. Ask an admin for an invite." };
  }

  const code = newOtpCode();
  await prisma.otpChallenge.create({
    data: {
      email,
      codeHash: hashValue(code),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  });
  await sendOtpEmail(email, code);
  return { ok: true as const };
}

export async function verifyOtp(emailInput: string, codeInput: string, nextPath?: string, adminMode = false) {
  const email = cleanEmail(emailInput);
  const code = codeInput.replace(/\D/g, "");
  if (!EMAIL.test(email) || code.length !== 6) {
    return { ok: false as const, error: "Enter the 6-digit code." };
  }

  if (!isEmailAllowed(email)) return { ok: false as const, error: NOT_ALLOWED_MESSAGE };

  const ip = await clientIp();
  const allowed = await consumeRateLimit(`otp-verify:${email}:${ip}`, 10, 15 * 60 * 1000);
  if (!allowed) return { ok: false as const, error: "Too many attempts. Request a new code." };

  const challenge = await prisma.otpChallenge.findFirst({
    where: { email, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  if (!challenge) return { ok: false as const, error: "That code has expired. Request a new one." };
  if (challenge.attempts >= 5) return { ok: false as const, error: "Too many attempts. Request a new code." };

  if (!safeEqual(challenge.codeHash, hashValue(code))) {
    await prisma.otpChallenge.update({ where: { id: challenge.id }, data: { attempts: { increment: 1 } } });
    return { ok: false as const, error: "That code is not right." };
  }

  await prisma.otpChallenge.update({ where: { id: challenge.id }, data: { consumedAt: new Date() } });

  let user = await prisma.user.findUnique({ where: { email } });
  if (user?.suspendedAt) return { ok: false as const, error: "This account is suspended." };
  if (!user) user = await prisma.user.create({ data: { email } });

  // Admin sign-in: a non-admin may still sign in as a normal user, but is never sent to /admin.
  const notAdmin = adminMode && !userIsAdmin(user);

  const token = newToken();
  await prisma.session.create({
    data: {
      userId: user.id,
      tokenHash: hashValue(token),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
  await setSessionCookie(token);
  if (notAdmin) return { ok: false as const, error: NOT_ADMIN_MESSAGE, notAdmin: true as const };
  redirect(adminMode ? "/admin" : safeNext(nextPath));
}

/** Admin email + password sign-in. All failures return the same generic error. */
export async function adminPasswordLogin(input: { email: string; password: string } | FormData) {
  const email = String(input instanceof FormData ? input.get("email") ?? "" : input?.email ?? "");
  const password = String(input instanceof FormData ? input.get("password") ?? "" : input?.password ?? "");

  const result = await authenticateAdminPassword(
    {
      findUserByEmail: (value) => prisma.user.findFirst({ where: { email: { equals: value, mode: "insensitive" } } }),
      isAdmin: userIsAdmin,
      isBlocked: isRateLimited,
      recordFailure: async (key, limit, windowMs) => {
        await consumeRateLimit(key, limit, windowMs);
      },
    },
    { email, password, ip: await clientIp() },
  );
  if (!result.ok) return { ok: false as const, error: ADMIN_LOGIN_ERROR };

  const token = newToken();
  await prisma.session.create({
    data: {
      userId: result.userId,
      tokenHash: hashValue(token),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
  await setSessionCookie(token);
  redirect("/admin");
}

export async function logout() {
  const { readSessionToken } = await import("@/lib/auth");
  const token = await readSessionToken();
  if (token) {
    await prisma.session.deleteMany({ where: { tokenHash: hashValue(token) } });
  }
  await clearSessionCookie();
  redirect("/");
}
