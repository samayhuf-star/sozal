#!/usr/bin/env node
// Set an admin's password hash. Never prints the password or the hash.
//   printf '%s\n%s\n' "$EMAIL" "$PASSWORD" | node scripts/set-admin-password.mjs [--allow-non-admin]
//   SET_PW_EMAIL=... SET_PW_PASSWORD=... node scripts/set-admin-password.mjs
// The hash format must match src/lib/auth/password.ts: "scrypt$<saltHex>$<hashHex>" (N=16384, r=8, p=1, keylen 64).
import { randomBytes, scrypt } from "node:crypto";
import { createInterface } from "node:readline";
import { PrismaClient } from "@prisma/client";

const allowNonAdmin = process.argv.includes("--allow-non-admin");

function hashPassword(password) {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, 64, { N: 16384, r: 8, p: 1 }, (error, key) => {
      if (error) reject(error);
      else resolve(`scrypt$${salt.toString("hex")}$${key.toString("hex")}`);
    });
  });
}

async function readTwoLines() {
  const lines = [];
  const rl = createInterface({ input: process.stdin, terminal: false });
  for await (const line of rl) {
    lines.push(line.replace(/\r$/, ""));
    if (lines.length === 2) break;
  }
  rl.close();
  return lines;
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

async function main() {
  let rawEmail = process.env.SET_PW_EMAIL;
  let password = process.env.SET_PW_PASSWORD;
  if (!rawEmail || !password) {
    if (process.stdin.isTTY) return fail("Provide email and password via stdin (two lines) or SET_PW_EMAIL / SET_PW_PASSWORD.");
    [rawEmail, password] = await readTwoLines();
  }
  const email = (rawEmail ?? "").trim().toLowerCase();
  if (!email || !password) return fail("Email and password are both required.");
  if (password.length < 8) return fail("Password must be at least 8 characters.");

  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });
    if (!user) return fail(`No user found for ${email}.`);
    const adminEmails = (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
    const isAdmin = user.platformRole === "ADMIN" || adminEmails.includes(user.email.trim().toLowerCase());
    if (!isAdmin && !allowNonAdmin) return fail(`${email} is not an admin. Re-run with --allow-non-admin to override.`);
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
    console.log(`password set for ${email}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(() => fail("Failed to set password (database or runtime error)."));
