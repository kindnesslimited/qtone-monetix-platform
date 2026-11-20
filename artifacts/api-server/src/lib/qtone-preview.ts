import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { readCookie } from "./paid-radio";
import { isQtoneSameOriginRequest } from "./qtone-auth";
import { getQtonePaidAccessExpiry, getMonetixTrialAccessExpiry } from "./qtone-membership";
import { resolvePlatformMarket } from "./platform-market";

function previewCookieName(req: Request): string {
  return resolvePlatformMarket(req) === "monetix" ? "monetix_preview_session" : "qtone_preview_session";
}
const PREVIEW_SECONDS = 180;
const PREVIEW_MS = PREVIEW_SECONDS * 1000;

type PreviewPayload = {
  version: 1;
  startedAt: number;
  expiresAt: number;
  nonce: string;
};

export type QtonePreviewState = {
  state: "active" | "expired" | "paid" | "trial";
  remainingSeconds: number;
  expiresAt: string;
  canPlay: boolean;
};

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) {
    throw new Error("QTONE preview signing is not configured.");
  }
  return value;
}

function sign(payload: string): string {
  return createHmac("sha256", secret())
    .update(`qtone-preview:v1:${payload}`)
    .digest("hex");
}

function stateFromToken(token: string | undefined, now = Date.now(), previewSeconds = PREVIEW_SECONDS): QtonePreviewState | null {
  if (!token || token.length > 1200) return null;
  const [payloadPart, signature, extra] = token.split(".");
  if (!payloadPart || !signature || extra || !/^[a-f0-9]{64}$/i.test(signature)) return null;
  let expected: string;
  try {
    expected = sign(payloadPart);
  } catch {
    return null;
  }
  const receivedBytes = Buffer.from(signature, "hex");
  const expectedBytes = Buffer.from(expected, "hex");
  if (receivedBytes.length !== expectedBytes.length || !timingSafeEqual(receivedBytes, expectedBytes)) {
    return null;
  }

  let payload: PreviewPayload;
  try {
    payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as PreviewPayload;
  } catch {
    return null;
  }
  if (
    payload.version !== 1 ||
    !Number.isSafeInteger(payload.startedAt) ||
    !Number.isSafeInteger(payload.expiresAt) ||
    ![PREVIEW_MS, 30_000].includes(payload.expiresAt - payload.startedAt) ||
    payload.startedAt > now + 5_000 ||
    typeof payload.nonce !== "string" ||
    payload.nonce.length < 20
  ) {
    return null;
  }
  // Honor the restored three-minute policy for an already signed, legacy
  // thirty-second token, without restarting its original start time.
  const deadline = payload.startedAt + previewSeconds * 1000;
  const remainingSeconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return {
    state: remainingSeconds > 0 ? "active" : "expired",
    remainingSeconds,
    expiresAt: new Date(deadline).toISOString(),
    canPlay: remainingSeconds > 0,
  };
}

export function getQtonePreviewState(req: Request): QtonePreviewState | null {
  if (!isQtoneSameOriginRequest(req)) return null;
  return stateFromToken(readCookie(req.headers.cookie, previewCookieName(req)));
}

export function hasActiveQtonePreview(req: Request): boolean {
  return getQtonePaidAccessExpiry(req) !== null || getMonetixTrialAccessExpiry(req) !== null || getQtonePreviewState(req)?.canPlay === true;
}

/** A fixed server-verified deadline, also used to stop long-running radio relays. */
export function getQtonePlaybackDeadline(req: Request): Date | null {
  const paid = getQtonePaidAccessExpiry(req);
  if (paid) return paid;
  const trial = getMonetixTrialAccessExpiry(req);
  if (trial) return trial;
  const preview = getQtonePreviewState(req);
  return preview?.canPlay ? new Date(preview.expiresAt) : null;
}

export function startQtonePreview(req: Request, res: Response, ignorePaidCookie = false): QtonePreviewState {
  const paidAccessExpiry = ignorePaidCookie ? null : getQtonePaidAccessExpiry(req);
  if (paidAccessExpiry) {
    return {
      state: "paid",
      remainingSeconds: 0,
      expiresAt: paidAccessExpiry.toISOString(),
      canPlay: true,
    };
  }
  const trialExpiry = getMonetixTrialAccessExpiry(req);
  if (trialExpiry) return {
    state: "trial",
    remainingSeconds: Math.max(0, Math.ceil((trialExpiry.getTime() - Date.now()) / 1000)),
    expiresAt: trialExpiry.toISOString(),
    canPlay: true,
  };
  const cookieName = previewCookieName(req);
  const existingCookie = readCookie(req.headers.cookie, cookieName);
  if (existingCookie) {
    const existingState = stateFromToken(existingCookie);
    if (existingState) return existingState;
    return {
      state: "expired",
      remainingSeconds: 0,
      expiresAt: new Date().toISOString(),
      canPlay: false,
    };
  }

  const startedAt = Date.now();
  const previewSeconds = PREVIEW_SECONDS;
  const payload: PreviewPayload = {
    version: 1,
    startedAt,
    expiresAt: startedAt + previewSeconds * 1000,
    nonce: randomBytes(24).toString("base64url"),
  };
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const token = `${payloadPart}.${sign(payloadPart)}`;
  const forwardedProtocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const secure = req.secure || forwardedProtocol === "https";
  res.append(
    "Set-Cookie",
    `${cookieName}=${token}; Path=/api/qtone; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
  );

  return {
    state: "active",
    remainingSeconds: previewSeconds,
    expiresAt: new Date(payload.expiresAt).toISOString(),
    canPlay: true,
  };
}
