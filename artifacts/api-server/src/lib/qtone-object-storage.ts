import { randomUUID } from "node:crypto";
import { File, Storage } from "@google-cloud/storage";

const SIDECAR = "http://127.0.0.1:1106";

const storage = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${SIDECAR}/token`,
    type: "external_account",
    credential_source: {
      url: `${SIDECAR}/credential`,
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

export class QtoneObjectNotFoundError extends Error {
  constructor() {
    super("Media object not found.");
    this.name = "QtoneObjectNotFoundError";
  }
}

function getPrivateObjectDir(): string {
  const dir = process.env.PRIVATE_OBJECT_DIR?.trim();
  if (!dir) throw new Error("Private object storage is not configured.");
  return dir.replace(/\/+$/, "");
}

function parseObjectPath(path: string): { bucketName: string; objectName: string } {
  const parts = path.split("/").filter(Boolean);
  if (parts.length < 2) throw new Error("Invalid object storage path.");
  return { bucketName: parts[0], objectName: parts.slice(1).join("/") };
}

async function signUploadUrl(bucketName: string, objectName: string): Promise<string> {
  const response = await fetch(`${SIDECAR}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: bucketName,
      object_name: objectName,
      method: "PUT",
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Could not sign upload URL (${response.status}).`);
  const result: unknown = await response.json();
  if (!result || typeof result !== "object" || !("signed_url" in result) ||
      typeof result.signed_url !== "string") {
    throw new Error("Storage returned an invalid signed URL.");
  }
  return result.signed_url;
}

export class QtoneObjectStorage {
  async createSocialReadUrl(objectPath: string): Promise<string> {
    const file = await this.getFile(objectPath);
    const response = await fetch(`${SIDECAR}/object-storage/signed-object-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bucket_name: file.bucket.name,
        object_name: file.name,
        method: "GET",
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error("Could not prepare the selected social media upload.");
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("signed_url" in data) || typeof data.signed_url !== "string") {
      throw new Error("Storage returned an invalid media URL.");
    }
    return data.signed_url;
  }

  browserProfileFile(digest: string, kind: "state" | "lease"): File {
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid browser profile key.");
    const { bucketName, objectName } = parseObjectPath(`${getPrivateObjectDir()}/browser-profiles/${digest}.${kind}`);
    return storage.bucket(bucketName).file(objectName);
  }

  async createUpload(): Promise<{ uploadUrl: string; objectPath: string }> {
    const id = randomUUID();
    const objectPath = `/objects/qtone/${id}`;
    const fullPath = `${getPrivateObjectDir()}/qtone/${id}`;
    const { bucketName, objectName } = parseObjectPath(fullPath);
    return { uploadUrl: await signUploadUrl(bucketName, objectName), objectPath };
  }

  async getFile(objectPath: string): Promise<File> {
    if (!/^\/objects\/qtone\/[0-9a-f-]{36}$/i.test(objectPath)) {
      throw new QtoneObjectNotFoundError();
    }
    const entityPath = `${getPrivateObjectDir()}/${objectPath.slice("/objects/".length)}`;
    const { bucketName, objectName } = parseObjectPath(entityPath);
    const file = storage.bucket(bucketName).file(objectName);
    const [exists] = await file.exists();
    if (!exists) throw new QtoneObjectNotFoundError();
    return file;
  }

  async deleteFile(objectPath: string): Promise<void> {
    try {
      const file = await this.getFile(objectPath);
      await file.delete({ ignoreNotFound: true });
    } catch (error) {
      if (error instanceof QtoneObjectNotFoundError) return;
      throw error;
    }
  }
}
