import { clerkClient, getAuth } from "@clerk/express";
import { and, eq, inArray } from "drizzle-orm";
import type { Request, RequestHandler } from "express";
import { db, radioOwnerApplicationsTable } from "@workspace/db";

export async function verifiedAccountEmails(req: Request): Promise<string[]> {
  const userId = getAuth(req).userId;
  if (!userId) return [];
  const user = await clerkClient.users.getUser(userId);
  if (user.banned) return [];
  return user.emailAddresses
    .filter((address) => address.verification?.status === "verified")
    .map((address) => address.emailAddress.trim().toLowerCase())
    .filter(Boolean);
}

export async function approvedOwnerApplications(req: Request) {
  const emails = await verifiedAccountEmails(req);
  if (!emails.length) return { email: null, applications: [] };
  const applications = await db.select().from(radioOwnerApplicationsTable).where(
    and(
      inArray(radioOwnerApplicationsTable.email, emails),
      eq(radioOwnerApplicationsTable.status, "approved"),
    ),
  );
  return { email: emails[0], applications };
}

export const requireRadioOwner: RequestHandler = async (req, res, next) => {
  if (!getAuth(req).userId) {
    res.status(401).json({ error: "Sign in with the email on your approved radio-owner application." });
    return;
  }
  try {
    const { applications } = await approvedOwnerApplications(req);
    if (!applications.length) {
      res.status(403).json({ error: "An approved radio-owner application is required." });
      return;
    }
    next();
  } catch (error) {
    req.log.error({ err: error }, "Unable to verify radio-owner access");
    res.status(503).json({ error: "Radio-owner access could not be verified. Please retry." });
  }
};
