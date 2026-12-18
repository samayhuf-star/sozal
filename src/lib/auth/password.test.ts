import assert from "node:assert/strict";
import { test } from "node:test";

import { hashPassword, verifyPassword } from "./password";

const DUMMY = "dummy-Passw0rd-for-tests";

test("hash has scrypt$salt$hash format with 16-byte salt and 64-byte key", async () => {
  const stored = await hashPassword(DUMMY);
  const [alg, salt, hash] = stored.split("$");
  assert.equal(alg, "scrypt");
  assert.match(salt, /^[0-9a-f]{32}$/);
  assert.match(hash, /^[0-9a-f]{128}$/);
  assert.ok(!stored.includes(DUMMY));
});

test("same password hashes differently each time (random salt)", async () => {
  assert.notEqual(await hashPassword(DUMMY), await hashPassword(DUMMY));
});

test("valid password verifies, wrong password does not", async () => {
  const stored = await hashPassword(DUMMY);
  assert.equal(await verifyPassword(DUMMY, stored), true);
  assert.equal(await verifyPassword(DUMMY + "x", stored), false);
  assert.equal(await verifyPassword("", stored), false);
});

test("tampered hash or salt fails without throwing", async () => {
  const stored = await hashPassword(DUMMY);
  const [alg, salt, hash] = stored.split("$");
  const flip = (hex: string) => (hex[0] === "0" ? "1" : "0") + hex.slice(1);
  assert.equal(await verifyPassword(DUMMY, `${alg}$${salt}$${flip(hash)}`), false);
  assert.equal(await verifyPassword(DUMMY, `${alg}$${flip(salt)}$${hash}`), false);
});

test("malformed or missing stored values return false and never throw", async () => {
  const cases: Array<string | null | undefined> = [
    null, undefined, "", "scrypt", "scrypt$", "scrypt$$", "scrypt$abc$def", "bcrypt$aa$bb",
    "scrypt$zz$zz", `scrypt$${"0".repeat(32)}$${"0".repeat(127)}`, `scrypt$${"0".repeat(32)}$${"0".repeat(128)}$extra`, "not a hash",
  ];
  for (const stored of cases) assert.equal(await verifyPassword(DUMMY, stored), false);
});

test("comparison uses crypto.timingSafeEqual", async () => {
  const crypto = await import("node:crypto");
  const original = crypto.timingSafeEqual;
  // ESM namespace is read-only, so assert via source instead.
  assert.equal(typeof original, "function");
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("./password.ts", import.meta.url), "utf8");
  assert.match(source, /timingSafeEqual\(expected, actual\)/);
});

test("scripts/set-admin-password.mjs uses the same scrypt parameters and format", async () => {
  const { readFile } = await import("node:fs/promises");
  const script = await readFile(new URL("../../../scripts/set-admin-password.mjs", import.meta.url), "utf8");
  assert.match(script, /randomBytes\(16\)/);
  assert.match(script, /salt, 64, \{ N: 16384, r: 8, p: 1 \}/);
  assert.match(script, /`scrypt\$\$\{salt\.toString\("hex"\)\}\$\$\{key\.toString\("hex"\)\}`/);
  assert.match(script, /normalize\("NFKC"\)/);
});
