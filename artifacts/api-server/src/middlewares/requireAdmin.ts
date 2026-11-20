import type { Request, RequestHandler } from "express";
import { getQtoneUserId, isQtoneAdmin } from "../lib/qtone-auth";

/** A verified Clerk identity or email-code session plus the owner-configured allowlist grants access. */
export async function isMonetixAdmin(req: Request): Promise<boolean> {
  return isQtoneAdmin(req);
}

export const requireAdmin: RequestHandler = async (req, res, next) => {
  try {
    if (!await getQtoneUserId(req)) {
      res.status(401).json({ error: "Sign in to administer Monetix." });
      return;
    }
    if (!await isMonetixAdmin(req)) {
      res.status(403).json({ error: "This account does not have Monetix administrator access." });
      return;
    }
    next();
  } catch (error) {
    req.log.error({ err: error }, "Unable to verify administrator access");
    res.status(503).json({ error: "Administrator access could not be verified. Please retry." });
  }
};
