import assert from "node:assert/strict";
import { test } from "node:test";

import { allowedEmails, signupsFlag, DEFAULT_ALLOWED_EMAILS, isEmailAllowed } from "./allowlist";

test("default list allows the six owners", () => {
  for (const email of DEFAULT_ALLOWED_EMAILS) assert.equal(isEmailAllowed(email, ""), true);
  assert.equal(DEFAULT_ALLOWED_EMAILS.length, 6);
});

test("known intruders are rejected", () => {
  assert.equal(isEmailAllowed("arpit@trendlanceinnovations.com", ""), false);
  assert.equal(isEmailAllowed("neerajsingh.uvt@gmail.com", ""), false);
});

test("matching ignores case and whitespace but not plus-addressing or lookalikes", () => {
  assert.equal(isEmailAllowed("  SamayHuf@Gmail.com ", ""), true);
  assert.equal(isEmailAllowed("samayhuf+other@gmail.com", ""), false);
  assert.equal(isEmailAllowed("samayhuf@gmail.com.evil.com", ""), false);
  assert.equal(isEmailAllowed("xsamayhuf@gmail.com", ""), false);
});

test("empty and missing emails are rejected", () => {
  assert.equal(isEmailAllowed("", ""), false);
  assert.equal(isEmailAllowed(null, ""), false);
  assert.equal(isEmailAllowed(undefined, ""), false);
});

test("SOZAL_ALLOWED_EMAILS replaces the default list", () => {
  const raw = " A@x.com, b@y.com ,,";
  assert.deepEqual(allowedEmails(raw), ["a@x.com", "b@y.com"]);
  assert.equal(isEmailAllowed("a@x.com", raw), true);
  assert.equal(isEmailAllowed("samayhuf@gmail.com", raw), false);
});

test("blank env value falls back to the default list", () => {
  assert.deepEqual(allowedEmails("  , "), [...DEFAULT_ALLOWED_EMAILS]);
});

test("signups are closed when the setting row is missing", () => {
  assert.equal(signupsFlag(undefined), false);
  assert.equal(signupsFlag(null), false);
  assert.equal(signupsFlag("false"), false);
  assert.equal(signupsFlag("true"), true);
});
