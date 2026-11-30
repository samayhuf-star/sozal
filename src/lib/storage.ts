import "server-only";

import { createHmac, timingSafeEqual } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";

import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { appUrl, authSecret, env } from "@/lib/env";

const ROOT = path.join(process.cwd(), "storage", "uploads");

export function r2Configured() {
  return Boolean(env("R2_ACCOUNT_ID") && env("R2_ACCESS_KEY_ID") && env("R2_SECRET_ACCESS_KEY") && env("R2_BUCKET"));
}

function r2() {
  return new S3Client({
    region: "auto",
    endpoint: `https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env("R2_ACCESS_KEY_ID")!,
      secretAccessKey: env("R2_SECRET_ACCESS_KEY")!,
    },
  });
}

export function signUploadToken(assetId: string, expiresAt: number) {
  const payload = `${assetId}.${expiresAt}`;
  const signature = createHmac("sha256", authSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyUploadToken(token: string) {
  const [assetId, expiresAt, signature] = token.split(".");
  if (!assetId || !expiresAt || !signature) return null;
  const expected = createHmac("sha256", authSecret()).update(`${assetId}.${expiresAt}`).digest("base64url");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
  if (Number(expiresAt) < Date.now()) return null;
  return { assetId };
}

export async function createUploadTarget(input: { assetId: string; contentType: string; storageKey: string }) {
  if (r2Configured()) {
    const command = new PutObjectCommand({
      Bucket: env("R2_BUCKET"),
      Key: input.storageKey,
      ContentType: input.contentType,
    });
    const uploadUrl = await getSignedUrl(r2(), command, { expiresIn: 60 * 10 });
    const publicBase = env("R2_PUBLIC_URL")?.replace(/\/$/, "");
    return {
      uploadUrl,
      method: "PUT" as const,
      publicUrl: publicBase ? `${publicBase}/${input.storageKey}` : null,
    };
  }

  const expiresAt = Date.now() + 10 * 60 * 1000;
  const token = signUploadToken(input.assetId, expiresAt);
  return {
    uploadUrl: `${appUrl()}/api/media/upload?token=${encodeURIComponent(token)}`,
    method: "PUT" as const,
    publicUrl: `${appUrl()}/api/media/file/${input.assetId}`,
  };
}

export async function objectExists(storageKey: string) {
  if (!r2Configured()) {
    try {
      await readFile(localPath(storageKey));
      return true;
    } catch {
      return false;
    }
  }
  try {
    await r2().send(new HeadObjectCommand({ Bucket: env("R2_BUCKET"), Key: storageKey }));
    return true;
  } catch {
    return false;
  }
}

export function localPath(storageKey: string) {
  return path.join(ROOT, storageKey);
}

export async function writeLocalObject(storageKey: string, body: Buffer) {
  const file = localPath(storageKey);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, body);
}

export async function readLocalObject(storageKey: string) {
  return readFile(localPath(storageKey));
}

/** Server-side write used by the API media upload: R2 when configured, else local disk. */
export async function putObject(storageKey: string, body: Buffer, contentType: string) {
  if (r2Configured()) {
    await r2().send(new PutObjectCommand({ Bucket: env("R2_BUCKET"), Key: storageKey, Body: body, ContentType: contentType }));
    const publicBase = env("R2_PUBLIC_URL")?.replace(/\/$/, "");
    return { publicUrl: publicBase ? `${publicBase}/${storageKey}` : null };
  }
  await writeLocalObject(storageKey, body);
  return { publicUrl: null };
}
