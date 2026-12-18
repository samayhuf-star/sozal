import assert from "node:assert/strict";
import { test } from "node:test";

import { ADMIN_LOGIN_ERROR, authenticateAdminPassword, type AdminLoginDeps } from "./admin-password-login";
import { hashPassword } from "./password";

const DUMMY = "dummy-Passw0rd-for-tests";

type U = { id: string; email: string; platformRole: string | null; suspendedAt: Date | null; passwordHash: string | null };

async function setup(overrides: Partial<U> = {}, adminEmails: string[] = []) {
  const user: U = { id: "u1", email: "admin@example.test", platformRole: "ADMIN", suspendedAt: null, passwordHash: await hashPassword(DUMMY), ...overrides };
  const failures = new Map<string, number>();
  const deps: AdminLoginDeps = {
    findUserByEmail: async (email) => (email.toLowerCase() === user.email.toLowerCase() ? user : null),
    isAdmin: (u) => u.platformRole === "ADMIN" || adminEmails.includes(u.email.toLowerCase()),
    isBlocked: async (key, limit) => (failures.get(key) ?? 0) >= limit,
    recordFailure: async (key) => void failures.set(key, (failures.get(key) ?? 0) + 1),
  };
  return { deps, failures };
}

const login = (deps: AdminLoginDeps, email: string, password: string, ip = "1.1.1.1") => authenticateAdminPassword(deps, { email, password, ip });

test("valid admin signs in; email is case-insensitive and trimmed", async () => {
  const { deps } = await setup();
  assert.deepEqual(await login(deps, "admin@example.test", DUMMY), { ok: true, userId: "u1" });
  assert.deepEqual(await login(deps, "  ADMIN@Example.TEST ", DUMMY), { ok: true, userId: "u1" });
});

test("admin by ADMIN_EMAILS (USER role) is accepted", async () => {
  const { deps } = await setup({ platformRole: "USER" }, ["admin@example.test"]);
  assert.equal((await login(deps, "admin@example.test", DUMMY)).ok, true);
});

test("wrong password, unknown email, non-admin, no hash and suspended all give the same generic error", async () => {
  const cases: Array<[string, Partial<U>, string, string]> = [
    ["wrong password", {}, "admin@example.test", "wrong-dummy-pw"],
    ["unknown email", {}, "nobody@example.test", DUMMY],
    ["non-admin", { platformRole: "USER" }, "admin@example.test", DUMMY],
    ["no passwordHash", { passwordHash: null }, "admin@example.test", DUMMY],
    ["suspended", { suspendedAt: new Date() }, "admin@example.test", DUMMY],
  ];
  for (const [name, overrides, email, password] of cases) {
    const { deps } = await setup(overrides);
    assert.deepEqual(await login(deps, email, password), { ok: false, error: ADMIN_LOGIN_ERROR }, name);
  }
});

test("empty email or password fails generically", async () => {
  const { deps } = await setup();
  assert.equal((await login(deps, "", DUMMY)).ok, false);
  assert.equal((await login(deps, "admin@example.test", "")).ok, false);
});

test("rate limit: 8 failures per email block even the correct password", async () => {
  const { deps } = await setup();
  for (let i = 0; i < 8; i++) assert.equal((await login(deps, "admin@example.test", "wrong-dummy-pw", `10.0.0.${i}`)).ok, false);
  assert.deepEqual(await login(deps, "admin@example.test", DUMMY, "10.9.9.9"), { ok: false, error: ADMIN_LOGIN_ERROR });
});

test("rate limit: 8 failures per IP block other emails from that IP", async () => {
  const { deps } = await setup();
  for (let i = 0; i < 8; i++) await login(deps, `user${i}@example.test`, "wrong-dummy-pw", "2.2.2.2");
  assert.equal((await login(deps, "admin@example.test", DUMMY, "2.2.2.2")).ok, false);
  assert.equal((await login(deps, "admin@example.test", DUMMY, "3.3.3.3")).ok, true);
});

test("successful logins do not count toward the limit", async () => {
  const { deps, failures } = await setup();
  for (let i = 0; i < 20; i++) assert.equal((await login(deps, "admin@example.test", DUMMY)).ok, true);
  assert.equal(failures.size, 0);
});
