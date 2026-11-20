import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";

const GUEST_COOKIE = "qtone_browser_guest";

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function guestBrowserOwnerId(req: Request, res: Response, secret = process.env.SESSION_SECRET): string {
  if (!secret) throw new Error("Browser session signing is not configured.");
  const sign = (id: string) => createHmac("sha256", secret).update(`browser-guest:${id}`).digest("base64url");
  const saved = req.headers.cookie?.split(";").find(part => part.trim().startsWith(`${GUEST_COOKIE}=`))?.trim().slice(GUEST_COOKIE.length + 1);
  if (saved && saved.length < 256) {
    const [id, signature] = saved.split(".");
    if (id && /^[0-9a-f-]{36}$/i.test(id) && signature) {
      const expected = Buffer.from(sign(id));
      const supplied = Buffer.from(signature);
      if (expected.length === supplied.length && timingSafeEqual(expected, supplied)) return `guest:${digest(id)}`;
    }
  }
  const id = randomUUID();
  const protocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? req.protocol;
  res.cookie(GUEST_COOKIE, `${id}.${sign(id)}`, {
    httpOnly: true, secure: protocol === "https", sameSite: "strict",
    path: "/api/qtone/social-browser", maxAge: 365 * 24 * 60 * 60_000,
  });
  return `guest:${digest(id)}`;
}
