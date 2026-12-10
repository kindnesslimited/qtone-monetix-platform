import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import type { BrowserContext } from "playwright-core";
import { QtoneObjectStorage } from "./qtone-object-storage";

type BrowserState = Awaited<ReturnType<BrowserContext["storageState"]>>;
const storage = new QtoneObjectStorage();
const LEASE_MS = 90_000;
export class BrowserProfileBusyError extends Error {
  constructor() { super("Browser profile is already open on another worker"); this.name = "BrowserProfileBusyError"; }
}
const missing = (error: unknown) => (error as { code?: number })?.code === 404;
function generation(value: string | number | undefined): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 1) throw new Error("Browser profile version is unavailable");
  return result;
}

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value) throw new Error("Private browser encryption is not configured");
  return value;
}

export function browserProfileKey(owner: string, key = secret()): string {
  return createHmac("sha256", key).update(`private-browser-profile-v1:${owner}`).digest("hex");
}

function encryptionKey(key: string) {
  return Buffer.from(hkdfSync("sha256", key, "qtone-monetix-browser", "profile-state-v1", 32));
}

export function sealBrowserProfile(value: unknown, ownerDigest: string, key = secret()): Buffer {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", encryptionKey(key), iv);
  cipher.setAAD(Buffer.from(ownerDigest));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), encrypted]);
}

export function openBrowserProfile(bytes: Buffer, ownerDigest: string, key = secret()): BrowserState {
  if (bytes.length < 30 || bytes[0] !== 1) throw new Error("Invalid encrypted browser profile");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(key), bytes.subarray(1, 13));
  decipher.setAAD(Buffer.from(ownerDigest));
  decipher.setAuthTag(bytes.subarray(13, 29));
  const data = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(29)), decipher.final()]).toString());
  if (!Array.isArray(data.cookies) || !Array.isArray(data.origins)) throw new Error("Invalid browser state");
  return data;
}

/** Metadata only. Never return cookies, tokens, storage values or object paths. */
export async function browserProfileStatus(ownerId: string) {
  const digest = browserProfileKey(ownerId);
  let savedAt: string | null = null, active = false;
  try {
    const [metadata] = await storage.browserProfileFile(digest, "state").getMetadata();
    savedAt = new Date(metadata.updated!).toISOString();
  } catch (error) { if (!missing(error)) throw error; }
  try {
    const [bytes] = await storage.browserProfileFile(digest, "lease").download();
    active = Number(JSON.parse(bytes.toString()).expiresAt) > Date.now();
  } catch (error) { if (!missing(error)) throw error; }
  return { savedAt, active };
}

export async function eraseSavedBrowserProfile(ownerId: string) {
  await storage.browserProfileFile(browserProfileKey(ownerId), "state").delete({ ignoreNotFound: true });
}

/** Private state uses authenticated encryption; a generation-checked lease prevents
 * competing API instances from overwriting the same visitor's credentials.
 */
export async function acquireBrowserProfile(ownerId: string) {
  const digest = browserProfileKey(ownerId), token = randomBytes(24).toString("hex");
  const stateFile = storage.browserProfileFile(digest, "state");
  const leaseFile = storage.browserProfileFile(digest, "lease");
  let leaseGeneration = 0, stateGeneration = 0;
  let queue = Promise.resolve();
  let released = false;

  try {
    const [metadata] = await leaseFile.getMetadata();
    leaseGeneration = generation(metadata.generation);
    const [bytes] = await leaseFile.download();
    const lease = JSON.parse(bytes.toString()) as { expiresAt: number };
    if (lease.expiresAt > Date.now()) throw new BrowserProfileBusyError();
  } catch (error) { if (!missing(error)) throw error; }

  const renew = async () => {
    await leaseFile.save(JSON.stringify({ token, expiresAt: Date.now() + LEASE_MS }), {
      resumable: false, preconditionOpts: { ifGenerationMatch: leaseGeneration },
      metadata: { contentType: "application/json", cacheControl: "private, no-store" },
    });
    const [metadata] = await leaseFile.getMetadata();
    leaseGeneration = generation(metadata.generation);
  };
  await renew();

  return {
    restore: async (context: BrowserContext) => {
      try {
        const [metadata] = await stateFile.getMetadata();
        stateGeneration = generation(metadata.generation);
        const [bytes] = await stateFile.download();
        await context.setStorageState(openBrowserProfile(bytes, digest));
      } catch (error) { if (!missing(error)) throw error; }
      await renew();
    },
    checkpoint: (context: BrowserContext) => {
      const save = queue.then(async () => {
        if (released) return;
        const state = await context.storageState({ indexedDB: true });
        // Do not persist the first-party capture extension's own internal origin.
        state.origins = state.origins.filter(origin => /^https?:\/\//.test(origin.origin));
        await renew();
        await stateFile.save(sealBrowserProfile(state, digest), {
          resumable: false, preconditionOpts: { ifGenerationMatch: stateGeneration },
          metadata: { contentType: "application/octet-stream", cacheControl: "private, no-store" },
        });
        const [metadata] = await stateFile.getMetadata();
        stateGeneration = generation(metadata.generation);
      });
      queue = save.catch(() => undefined);
      return save;
    },
    erase: () => {
      const erase = queue.then(() => stateFile.delete({ ignoreNotFound: true })).then(() => undefined);
      queue = erase.catch(() => undefined);
      return erase;
    },
    release: async () => {
      await queue;
      released = true;
      await leaseFile.save(JSON.stringify({ token, expiresAt: 0 }), {
        resumable: false, preconditionOpts: { ifGenerationMatch: leaseGeneration },
        metadata: { cacheControl: "private, no-store" },
      });
    },
  };
}
