import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { readCookie } from "./paid-radio";
import { resolvePlatformMarket } from "./platform-market";

function cookieName(req: Request) {
  return resolvePlatformMarket(req) === "monetix" ? "monetix_member_access" : "qtone_member_access";
}

type MembershipPayload = {
  version: 1;
  orderId: string;
  expiresAt: number;
  kind?: "trial";
};

function signingSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("QTONE access signing is not configured.");
  return secret;
}

function sign(payload: string, req: Request): string {
  return createHmac("sha256", signingSecret())
    .update(`${resolvePlatformMarket(req)}-member-access:v1:${payload}`)
    .digest("hex");
}

export function getQtonePaidAccessExpiry(req: Request, now = Date.now()): Date | null {
  return getAccessExpiry(req, now, false);
}

export function getMonetixTrialAccessExpiry(req: Request, now = Date.now()): Date | null {
  // Legacy trial records/cookies remain for audit, but Monetix is now paid-only.
  return null;
}

function getAccessExpiry(req: Request, now: number, trial: boolean): Date | null {
  const token = readCookie(req.headers.cookie, cookieName(req));
  if (!token || token.length > 1200) return null;
  const [payloadPart, signature, extra] = token.split(".");
  if (!payloadPart || !signature || extra || !/^[a-f0-9]{64}$/i.test(signature)) return null;
  let expected: string;
  try {
    expected = sign(payloadPart, req);
  } catch {
    return null;
  }
  const expectedBytes = Buffer.from(expected, "hex");
  const signatureBytes = Buffer.from(signature, "hex");
  if (
    expectedBytes.length !== signatureBytes.length ||
    !timingSafeEqual(expectedBytes, signatureBytes)
  ) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as MembershipPayload;
    if (
      payload.version !== 1 ||
      (trial ? payload.kind !== "trial" : payload.kind !== undefined) ||
      typeof payload.orderId !== "string" ||
      payload.orderId.length > 64 ||
      !Number.isSafeInteger(payload.expiresAt) ||
      payload.expiresAt <= now
    ) {
      return null;
    }
    return new Date(payload.expiresAt);
  } catch {
    return null;
  }
}

export function setQtonePaidAccessCookie(
  req: Request,
  res: Response,
  orderId: string,
  expiresAt: Date,
  kind?: "trial",
): void {
  const currentExpiry = getQtonePaidAccessExpiry(req);
  if (currentExpiry && currentExpiry.getTime() > expiresAt.getTime()) return;
  const payload: MembershipPayload = {
    version: 1,
    orderId,
    expiresAt: expiresAt.getTime(),
    ...(kind ? { kind } : {}),
  };
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const token = `${payloadPart}.${sign(payloadPart, req)}`;
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  const forwardedProtocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const secure = req.secure || forwardedProtocol === "https";
  res.append(
    "Set-Cookie",
    `${cookieName(req)}=${token}; Path=/api/qtone; Max-Age=${maxAge}; Expires=${expiresAt.toUTCString()}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
  );
}

export function clearPaidAccessCookie(req: Request, res: Response) {
  res.append("Set-Cookie", `${cookieName(req)}=; Path=/api/qtone; Max-Age=0; HttpOnly; SameSite=Lax; Secure`);
  // The current request must not continue using the token just invalidated.
  req.headers.cookie = (req.headers.cookie ?? "").split(";")
    .filter(part => !part.trim().startsWith(`${cookieName(req)}=`)).join(";");
}
