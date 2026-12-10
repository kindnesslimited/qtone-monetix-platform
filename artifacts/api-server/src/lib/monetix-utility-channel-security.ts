import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { requireQtoneAuth } from "./qtone-auth";

const CHANNEL_HEADER = "x-monetix-internal-channel";
const TIME_HEADER = "x-monetix-internal-time";
const SIGNATURE_HEADER = "x-monetix-internal-signature";
const WINDOW_MS = 30_000;

function signingSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("Internal utility channel signing is unavailable.");
  return secret;
}

function canonicalBody(body: unknown): string {
  return body && typeof body === "object" && Object.keys(body).length
    ? JSON.stringify(body) : "";
}

function signature(channel: "ussd" | "whatsapp", timestamp: string, method: string, path: string, body: string): Buffer {
  return createHmac("sha256", signingSecret())
    .update(`monetix-utility-channel:v1\n${channel}\n${timestamp}\n${method.toUpperCase()}\n${path}\n${body}`)
    .digest();
}

export function makeMonetixUtilityChannelHeaders(
  channel: "ussd" | "whatsapp",
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Record<string, string> {
  const timestamp = String(Date.now());
  return {
    [CHANNEL_HEADER]: channel,
    [TIME_HEADER]: timestamp,
    [SIGNATURE_HEADER]: signature(channel, timestamp, method, path, canonicalBody(body)).toString("hex"),
  };
}

function isLoopback(address: string | undefined): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

export function verifyMonetixUtilityChannelRequest(req: Request): "ussd" | "whatsapp" | null {
  const channel = req.get(CHANNEL_HEADER);
  const timestamp = req.get(TIME_HEADER);
  const supplied = req.get(SIGNATURE_HEADER);
  const address = req.socket.remoteAddress;
  if (!isLoopback(address) || (channel !== "ussd" && channel !== "whatsapp") ||
      !timestamp || !/^\d{13}$/.test(timestamp) || !supplied || !/^[a-f0-9]{64}$/i.test(supplied)) return null;
  const time = Number(timestamp);
  if (!Number.isSafeInteger(time) || Math.abs(Date.now() - time) > WINDOW_MS) return null;
  try {
    const expected = signature(channel, timestamp, req.method, req.originalUrl, canonicalBody(req.body));
    const actual = Buffer.from(supplied, "hex");
    return expected.length === actual.length && timingSafeEqual(expected, actual) ? channel : null;
  } catch {
    return null;
  }
}

export function isTrustedMonetixUtilityChannelRequest(res: Response): boolean {
  return res.locals.monetixUtilityChannel === "ussd" || res.locals.monetixUtilityChannel === "whatsapp";
}

export const requireQtoneAuthOrMonetixUtilityChannel: RequestHandler = (req, res, next) => {
  const channel = verifyMonetixUtilityChannelRequest(req);
  if (channel) {
    res.locals.monetixUtilityChannel = channel;
    next();
    return;
  }
  void requireQtoneAuth(req, res, next);
};
