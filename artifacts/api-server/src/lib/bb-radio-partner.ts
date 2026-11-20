import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const claimsSchema = z.object({
  aud: z.literal("bb-kigali-radio"),
  site: z.enum(["bbkigali.com", "web.bbkigali.com"]),
  sub: z.string().min(1).max(128),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().nonnegative(),
}).strict();

type GrantResult =
  | { status: "none" | "invalid" | "unavailable" }
  | { status: "authorized"; site: string; expiresAt: Date };

// Report configuration health without exposing the credential or its length.
export function bbRadioConfigurationStatus(
  secret = process.env.BB_KIGALI_RADIO_SHARED_SECRET,
): "ready" | "missing" | "too_short" {
  if (!secret) return "missing";
  return secret.length >= 32 ? "ready" : "too_short";
}

// This credential is supplied ONLY by B&B's authenticated backend proxy.
// Origin/Referer, URL parameters and browser cookies cannot mint this grant.
export function verifyBbRadioGrant(
  authorization: string | undefined,
  stationSlug: string,
  secret = process.env.BB_KIGALI_RADIO_SHARED_SECRET,
  now = Date.now(),
): GrantResult {
  if (!authorization || !/^BBRadio(?:\s|$)/i.test(authorization)) return { status: "none" };
  if (stationSlug !== "bb-kigali-fm" || authorization.length > 2048) return { status: "invalid" };
  if (!secret || bbRadioConfigurationStatus(secret) !== "ready") return { status: "unavailable" };
  const match = /^BBRadio bb1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/i.exec(authorization);
  if (!match) return { status: "invalid" };
  const [, encodedClaims, encodedSignature] = match;
  const expected = createHmac("sha256", secret).update(`bb1.${encodedClaims}`).digest();
  const received = Buffer.from(encodedSignature!, "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return { status: "invalid" };
  try {
    const parsed = claimsSchema.safeParse(JSON.parse(Buffer.from(encodedClaims!, "base64url").toString("utf8")));
    if (!parsed.success) return { status: "invalid" };
    const claims = parsed.data;
    const nowSeconds = Math.floor(now / 1000);
    if (claims.iat > nowSeconds + 5 || claims.exp <= nowSeconds ||
      claims.exp <= claims.iat || claims.exp - claims.iat > 300) return { status: "invalid" };
    return { status: "authorized", site: claims.site, expiresAt: new Date(claims.exp * 1000) };
  } catch {
    return { status: "invalid" };
  }
}
