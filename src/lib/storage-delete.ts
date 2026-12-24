import "server-only";

import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";

import { env } from "@/lib/env";
import { r2Configured } from "@/lib/storage";

/** Delete an object from R2 when R2 is configured. */
export async function deleteRemoteObject(storageKey: string) {
  if (!r2Configured()) return;
  const client = new S3Client({
    region: "auto",
    endpoint: "https://" + env("R2_ACCOUNT_ID") + ".r2.cloudflarestorage.com",
    credentials: { accessKeyId: env("R2_ACCESS_KEY_ID") ?? "", secretAccessKey: env("R2_SECRET_ACCESS_KEY") ?? "" },
  });
  await client.send(new DeleteObjectCommand({ Bucket: env("R2_BUCKET"), Key: storageKey }));
}
