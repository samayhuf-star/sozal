import "server-only";

import { inflateRawSync } from "zlib";

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

export type ZipLimits = { maxEntries: number; maxTotalBytes: number; maxEntryBytes: number };

const DEFAULT_LIMITS: ZipLimits = { maxEntries: 2000, maxTotalBytes: 300 * 1024 * 1024, maxEntryBytes: 20 * 1024 * 1024 };

/** Normalise a path inside the archive and refuse anything that climbs out of it. */
export function cleanZipPath(name: string) {
  const parts = name.replace(/\\/g, "/").split("/").filter((part) => part && part !== ".");
  if (parts.some((part) => part === "..")) return null;
  return parts.join("/");
}

/**
 * Minimal reader for standard (non-zip64) archives: stored and deflated entries only.
 * Returns file entries keyed by their cleaned path; folders and macOS metadata are skipped.
 */
export function readZip(buffer: Buffer, limits: ZipLimits = DEFAULT_LIMITS): Map<string, Buffer> {
  const minEnd = Math.max(0, buffer.length - 0xffff - 22);
  let eocd = -1;
  for (let i = buffer.length - 22; i >= minEnd; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("That file is not a zip archive.");

  const count = buffer.readUInt16LE(eocd + 10);
  const dirOffset = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || dirOffset === 0xffffffff) throw new Error("Zip64 archives are not supported.");
  if (count > limits.maxEntries) throw new Error(`The zip has more than ${limits.maxEntries} entries.`);

  const files = new Map<string, Buffer>();
  let total = 0;
  let pos = dirOffset;
  for (let n = 0; n < count; n += 1) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== CENTRAL_SIG) throw new Error("The zip directory is damaged.");
    const flags = buffer.readUInt16LE(pos + 8);
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const size = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const rawName = buffer.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;

    if (rawName.endsWith("/") || rawName.startsWith("__MACOSX/") || rawName.split("/").pop()?.startsWith("._")) continue;
    const name = cleanZipPath(rawName);
    if (!name) throw new Error(`Unsafe path in zip: ${rawName}`);
    if (flags & 0x1) throw new Error("Encrypted zips are not supported.");
    if (size > limits.maxEntryBytes) throw new Error(`${name} is too large.`);
    total += size;
    if (total > limits.maxTotalBytes) throw new Error("The zip unpacks to more than the allowed size.");

    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOCAL_SIG) throw new Error(`Damaged entry: ${name}`);
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLen + localExtraLen;
    const data = buffer.subarray(start, start + compressedSize);
    if (data.length !== compressedSize) throw new Error(`Truncated entry: ${name}`);

    let body: Buffer;
    if (method === 0) body = Buffer.from(data);
    else if (method === 8) body = inflateRawSync(data, { maxOutputLength: limits.maxEntryBytes });
    else throw new Error(`${name} uses an unsupported compression method.`);
    if (body.length !== size) throw new Error(`Size mismatch for ${name}.`);
    files.set(name, body);
  }
  return files;
}
