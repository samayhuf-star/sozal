import assert from "node:assert/strict";
import test from "node:test";

import { BRAND_DESCRIPTION_MAX, isPrivateAddress, parseBrandUpdate, validateLogoDataUrl } from "@/lib/brand-edit";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

test("accepts name, description, timezone and a data URL logo", () => {
  const result = parseBrandUpdate({ name: "  Build with Samay ", description: " Courses & tips \r\n second line ", timezone: "UTC", logoUrl: PNG });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.data, { name: "Build with Samay", description: "Courses & tips \n second line", timezone: "UTC", logoUrl: PNG });
  assert.equal(result.remoteLogoUrl, undefined);
});

test("empty description and empty logo clear the stored values", () => {
  const result = parseBrandUpdate({ description: "   ", logoUrl: "" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.data.description, null);
  assert.equal(result.data.logoUrl, null);
});

test("fields that are left out stay untouched", () => {
  const result = parseBrandUpdate({ description: "Only this" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(Object.keys(result.data), ["description"]);
});

test("rejects bad names, long descriptions and unknown timezones", () => {
  assert.equal(parseBrandUpdate({ name: "A" }).ok, false);
  assert.equal(parseBrandUpdate({ name: "x".repeat(81) }).ok, false);
  assert.equal(parseBrandUpdate({ name: 42 }).ok, false);
  assert.equal(parseBrandUpdate({ description: "d".repeat(BRAND_DESCRIPTION_MAX + 1) }).ok, false);
  assert.equal(parseBrandUpdate({ description: "d".repeat(BRAND_DESCRIPTION_MAX) }).ok, true);
  assert.equal(parseBrandUpdate({ timezone: "Mars/Base" }).ok, false);
  assert.equal(parseBrandUpdate({}).ok, false);
});

test("logo: only image data URLs or https links are accepted", () => {
  assert.equal(parseBrandUpdate({ logoUrl: "data:text/html;base64,AAAA" }).ok, false);
  assert.equal(parseBrandUpdate({ logoUrl: "javascript:alert(1)" }).ok, false);
  assert.equal(parseBrandUpdate({ logoUrl: "http://example.com/a.png" }).ok, false);
  assert.equal(parseBrandUpdate({ logoUrl: "data:image/svg+xml;base64,AAAA" }).ok, false);
  const big = "data:image/png;base64," + "A".repeat(430_000);
  assert.equal(validateLogoDataUrl(big).ok, false);
  const remote = parseBrandUpdate({ logoUrl: "https://example.com/logo.png" });
  assert.equal(remote.ok, true);
  if (remote.ok) assert.equal(remote.remoteLogoUrl, "https://example.com/logo.png");
});

test("private network addresses are blocked for image links", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1", "fd00::1", "::ffff:10.0.0.1"]) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  for (const address of ["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"]) {
    assert.equal(isPrivateAddress(address), false, address);
  }
});
