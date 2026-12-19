// Next.js bundles its own copy of server/send-response into .next/server/chunks at build time, and that
// copy drops any Content-Length set by a route handler (so responses go out chunked). iOS Safari and the
// media Range checks need Content-Length, so allow it through in the bundled copy after "next build".
// No Sozal route sets Content-Encoding itself, so the declared length matches the body.
import fs from "node:fs";
import path from "node:path";

const dir = path.join(process.cwd(), ".next", "server", "chunks");
let patched = 0;

for (const name of fs.readdirSync(dir)) {
  if (!name.endsWith(".js")) continue;
  const file = path.join(dir, name);
  const src = fs.readFileSync(file, "utf8");
  if (!src.includes('"content-length","content-encoding","transfer-encoding"')) continue;
  // Drop only "content-length" from the bundled forbidden-header list so handler-set lengths are sent.
  const out = src.replace('"content-length","content-encoding","transfer-encoding"', '"content-encoding","transfer-encoding"');
  if (out !== src) {
    fs.writeFileSync(file, out);
    patched++;
  }
}

if (patched === 0) {
  console.error("[patch-next-content-length] target not found in .next/server/chunks; Next.js internals may have changed");
  process.exit(1);
}
console.log("[patch-next-content-length] patched", patched, "chunk(s)");
