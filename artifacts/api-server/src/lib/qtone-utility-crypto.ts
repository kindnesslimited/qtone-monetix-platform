import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("Utility order security is unavailable.");
  return value;
}

export function hashUtilityData(value: string): string {
  return createHmac("sha256", secret()).update(`qtone-utility:${value}`).digest("hex");
}

export function encryptUtilityData(value: string): string {
  const iv = randomBytes(12);
  const key = createHash("sha256").update(`qtone-utility:${secret()}`).digest();
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map(part => part.toString("base64url")).join(".");
}

export function decryptUtilityData(value: string): string {
  const [iv, tag, data] = value.split(".");
  if (!iv || !tag || !data) throw new Error("Stored utility data is unavailable.");
  const key = createHash("sha256").update(`qtone-utility:${secret()}`).digest();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
