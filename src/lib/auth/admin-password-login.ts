import { verifyPassword } from "./password";

export const ADMIN_LOGIN_ERROR = "Invalid admin email or password.";
export const ADMIN_LOGIN_MAX_FAILURES = 8;
export const ADMIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;

// Verified against when the account does not exist, so response time does not reveal it.
const DUMMY_HASH = `scrypt$${"0".repeat(32)}$${"0".repeat(128)}`;

type LoginUser = { id: string; email: string; platformRole?: string | null; suspendedAt: Date | null; passwordHash: string | null };

export type AdminLoginDeps = {
  findUserByEmail: (email: string) => Promise<LoginUser | null>;
  isAdmin: (user: LoginUser) => boolean;
  /** True when this key already has `limit` failures inside the window. */
  isBlocked: (key: string, limit: number, windowMs: number) => Promise<boolean>;
  recordFailure: (key: string, limit: number, windowMs: number) => Promise<void>;
};

export type AdminLoginResult = { ok: true; userId: string } | { ok: false; error: string };

const FAIL: AdminLoginResult = { ok: false, error: ADMIN_LOGIN_ERROR };

/** Pure decision logic for admin password sign-in. Every failure returns the same generic error. */
export async function authenticateAdminPassword(
  deps: AdminLoginDeps,
  input: { email: string; password: string; ip: string },
): Promise<AdminLoginResult> {
  const email = (input.email ?? "").trim().toLowerCase().slice(0, 320);
  const password = typeof input.password === "string" ? input.password : "";
  const emailKey = `admin-pw:email:${email}`;
  const ipKey = `admin-pw:ip:${input.ip}`;

  const [emailBlocked, ipBlocked] = await Promise.all([
    deps.isBlocked(emailKey, ADMIN_LOGIN_MAX_FAILURES, ADMIN_LOGIN_WINDOW_MS),
    deps.isBlocked(ipKey, ADMIN_LOGIN_MAX_FAILURES, ADMIN_LOGIN_WINDOW_MS),
  ]);
  if (emailBlocked || ipBlocked) return FAIL;

  const fail = async () => {
    await Promise.all([
      deps.recordFailure(emailKey, ADMIN_LOGIN_MAX_FAILURES, ADMIN_LOGIN_WINDOW_MS),
      deps.recordFailure(ipKey, ADMIN_LOGIN_MAX_FAILURES, ADMIN_LOGIN_WINDOW_MS),
    ]);
    return FAIL;
  };

  if (!email || !password || password.length > 1024) return fail();

  const user = await deps.findUserByEmail(email);
  const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !passwordOk || user.suspendedAt || !user.passwordHash || !deps.isAdmin(user)) return fail();
  return { ok: true, userId: user.id };
}
