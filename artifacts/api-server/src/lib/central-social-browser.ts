import type { IncomingMessage } from "node:http";
import type { Request } from "express";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { centralSocialBrowserTable, db, qtoneAdminAuditTable } from "@workspace/db";
import { getQtoneCreatorSession, isQtoneOtpAdminUser } from "./qtone-auth";
import { browserProfileStatus, eraseSavedBrowserProfile } from "./remote-browser-profiles";
import type { CentralOperatorAuthorization } from "./browser-launch-ticket";
import { centralOperatorProfileScope, centralSocialProviders } from "./central-social-policy";

const SHARED_ID = "qtone-monetix-shared";

export async function centralBrowserControl() {
  await db.insert(centralSocialBrowserTable).values({ id: SHARED_ID })
    .onConflictDoNothing({ target: centralSocialBrowserTable.id });
  const [control] = await db.select().from(centralSocialBrowserTable)
    .where(eq(centralSocialBrowserTable.id, SHARED_ID));
  if (!control) throw new Error("Central browser control unavailable");
  return control;
}

/** Only the app's existing first-party, revocable private admin session is used
 * for operator authority. Never trust viewer-cookie possession or a client role. */
export async function authorizeCentralOperator(
  authorization: CentralOperatorAuthorization,
  request: Request | IncomingMessage,
  market: "qtone" | "monetix",
): Promise<boolean> {
  const adapter = {
    headers: request.headers,
    get: (name: string) => {
      const value = request.headers[name.toLowerCase()];
      return Array.isArray(value) ? value[0] : value;
    },
  } as Request;
  const session = await getQtoneCreatorSession(adapter);
  if (!session || session.id !== authorization.administratorSessionId ||
    session.userId !== authorization.administratorId ||
    !await isQtoneOtpAdminUser(session.userId, market)) return false;
  return (await centralBrowserControl()).revision === authorization.revision;
}

export async function centralBrowserStatus(privateAdminSignInRequired: boolean) {
  let control = await centralBrowserControl();
  if (control.pendingEraseRevision) {
    await cleanupPendingCentralProfile(control.pendingEraseRevision);
    control = await centralBrowserControl();
  }
  const profile = await browserProfileStatus(centralOperatorProfileScope(control.revision));
  return {
    revision: control.revision,
    profileState: profile.savedAt ? "saved_unverified" as const : "empty" as const,
    savedAt: profile.savedAt,
    operatorSessionActive: profile.active,
    privateAdminSignInRequired,
    cleanupPending: Boolean(control.pendingEraseRevision),
    memberAccess: "disabled" as const,
    providers: centralSocialProviders.map(provider => ({ ...provider })),
  };
}

async function cleanupPendingCentralProfile(revision: string): Promise<boolean> {
  const scope = centralOperatorProfileScope(revision);
  await eraseSavedBrowserProfile(scope);
  // Keep the durable cleanup marker until the old writer has released its lease.
  // A crashed worker's lease expires; a later admin status request retries cleanup.
  if ((await browserProfileStatus(scope)).active) return false;
  await eraseSavedBrowserProfile(scope);
  await db.update(centralSocialBrowserTable).set({ pendingEraseRevision: null })
    .where(and(eq(centralSocialBrowserTable.id, SHARED_ID), eq(centralSocialBrowserTable.pendingEraseRevision, revision)));
  return true;
}

export async function revokeCentralBrowser(administratorId: string) {
  const control = await centralBrowserControl();
  if (control.pendingEraseRevision) {
    if (!await cleanupPendingCentralProfile(control.pendingEraseRevision)) throw new Error("Operator cleanup is pending");
    return;
  }
  const oldRevision = await db.transaction(async tx => {
    const [current] = await tx.select().from(centralSocialBrowserTable)
      .where(eq(centralSocialBrowserTable.id, SHARED_ID)).for("update");
    if (!current) throw new Error("Central browser control unavailable");
    if (current.pendingEraseRevision) throw new Error("Operator cleanup is pending");
    const revision = randomUUID();
    await tx.update(centralSocialBrowserTable).set({ revision, pendingEraseRevision: current.revision, updatedAt: new Date() })
      .where(eq(centralSocialBrowserTable.id, SHARED_ID));
    await tx.insert(qtoneAdminAuditTable).values({
      actorId: administratorId, action: "central_social_browser_revoked",
      entityType: "central_social_browser", entityId: SHARED_ID,
      beforeState: { revision: current.revision }, afterState: { revision },
      note: "Revoked shared operator state for QTONE and Monetix. Personal profiles were not changed.",
    });
    return current.revision;
  });
  // A running operator detects the revision change, drains pending saves and
  // erases again on close, preventing a queued save from restoring cleared data.
  if (!await cleanupPendingCentralProfile(oldRevision)) throw new Error("Operator cleanup is pending");
}
