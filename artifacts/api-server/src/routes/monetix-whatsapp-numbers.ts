import { Router, type IRouter, type Request, type Response } from "express";
import { and, desc, eq, ne } from "drizzle-orm";
import {
  db, monetixWhatsAppNumbersTable, monetixWhatsAppNumberRequestsTable,
  monetixWhatsAppNumberRequestEventsTable, qtoneCreatorsTable,
} from "@workspace/db";
import {
  AssignMonetixWhatsAppNumberBody, AssignMonetixWhatsAppNumberParams, AssignMonetixWhatsAppNumberResponse,
  ChangeMonetixWhatsAppNumberStatusBody, ChangeMonetixWhatsAppNumberStatusParams,
  ChangeMonetixWhatsAppNumberStatusResponse, GetMonetixWhatsAppProviderResponse,
  ListAdminMonetixWhatsAppNumbersResponse, ListMyMonetixWhatsAppNumbersResponse,
} from "@workspace/api-zod";
import { requireMonetixMarket, requireMonetixAdmin, requireMonetixCreator } from "./monetix-whatsapp-requests";
import { readMonetixWhatsAppProvider, monetixWhatsAppAssets } from "../lib/monetix-whatsapp-cloud";
import { assignmentBlockReason, numberStatusBlockReason } from "../lib/whatsapp-assignment-rules";
import { canonicalWhatsAppPhone } from "../lib/whatsapp-provider-state";
import { protectMonetixWhatsAppPhone, revealMonetixWhatsAppPhone } from "../lib/monetix-whatsapp-requests";
import { isCountryInPlatformMarket } from "../lib/platform-market";

const router: IRouter = Router();
router.use("/qtone/admin/monetix-whatsapp-provider", requireMonetixMarket, requireMonetixAdmin);
router.use("/qtone/admin/monetix-whatsapp-numbers", requireMonetixMarket, requireMonetixAdmin);
router.use("/qtone/me/monetix-whatsapp-numbers", requireMonetixMarket, requireMonetixCreator);
type NumberRow = typeof monetixWhatsAppNumbersTable.$inferSelect;
type Creator = { id: string; displayName: string; handle: string };

function publicNumber(row: NumberRow) {
  return {
    id: row.id, displayPhoneNumber: revealMonetixWhatsAppPhone(row.phoneCiphertext),
    businessDisplayName: row.businessDisplayName, status: row.status,
    qualityRating: row.qualityRating, lastVerifiedAt: row.lastVerifiedAt.toISOString(), createdAt: row.createdAt.toISOString(),
  };
}
function adminNumber(row: NumberRow, creator: Creator) {
  return {
    ...publicNumber(row), creatorId: creator.id, creatorName: creator.displayName, creatorHandle: creator.handle,
    requestId: row.requestId, phoneNumberId: row.phoneNumberId, providerStatus: row.providerStatus,
  };
}
function actor(res: Response): string { return res.locals.monetixWhatsAppActorId; }
function errorResult(req: Request, res: Response, error: unknown) {
  const typed = error as { statusCode?: number; message?: string; code?: string; cause?: { code?: string } };
  if (typed.code === "23505" || typed.cause?.code === "23505") {
    res.status(409).json({ error: "This number, request, or creator already has an assignment. Refresh the list; no duplicate assignment was made." });
  } else if (typed.statusCode && [404, 409, 503].includes(typed.statusCode)) {
    res.status(typed.statusCode).json({ error: typed.message });
  } else {
    req.log.error({ err: error }, "Monetix WhatsApp number operation failed");
    res.status(503).json({ error: "The WhatsApp number operation could not be completed. Please retry." });
  }
}
function fail(message: string, statusCode = 409): never { throw Object.assign(new Error(message), { statusCode }); }

router.get("/qtone/admin/monetix-whatsapp-provider", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "private, no-store");
  res.json(GetMonetixWhatsAppProviderResponse.parse(await readMonetixWhatsAppProvider()));
});

router.post("/qtone/admin/monetix-whatsapp-provider/refresh", async (req, res): Promise<void> => {
  try {
    const state = await readMonetixWhatsAppProvider(true);
    // Provider authentication failures mean unknown, not disconnected.
    // Never alter assignments based on a failed or incomplete inventory response.
    if (state.available && state.inventoryComplete) {
      const rows = await db.select({ number: monetixWhatsAppNumbersTable, creator: qtoneCreatorsTable })
        .from(monetixWhatsAppNumbersTable).innerJoin(qtoneCreatorsTable, eq(monetixWhatsAppNumbersTable.creatorId, qtoneCreatorsTable.id))
        .where(and(
          eq(monetixWhatsAppNumbersTable.wabaId, monetixWhatsAppAssets().wabaId),
          ne(monetixWhatsAppNumbersTable.status, "disconnected"), ne(qtoneCreatorsTable.countryCode, "RW"),
        ));
      for (const { number } of rows) {
        const phone = state.phoneNumbers.find(item => item.id === number.phoneNumberId);
        const numberMatches = phone && canonicalWhatsAppPhone(phone.displayPhoneNumber) === revealMonetixWhatsAppPhone(number.phoneCiphertext);
        const safe = phone?.assignable && numberMatches;
        await db.transaction(async tx => {
          const [current] = await tx.select().from(monetixWhatsAppNumbersTable)
            .where(eq(monetixWhatsAppNumbersTable.id, number.id)).for("update");
          if (!current || current.status === "disconnected") return;
          const shouldSuspend = current.status === "active" && !safe;
          await tx.update(monetixWhatsAppNumbersTable).set({
            providerStatus: phone?.providerStatus ?? "NOT_IN_ACCOUNT", qualityRating: phone?.qualityRating ?? null,
            lastVerifiedAt: new Date(state.checkedAt), updatedAt: new Date(),
            ...(shouldSuspend ? { status: "suspended" as const } : {}),
          }).where(eq(monetixWhatsAppNumbersTable.id, current.id));
          if (shouldSuspend) {
            await tx.update(monetixWhatsAppNumberRequestsTable).set({
              status: "suspended", statusMessage: "Your number's Monetix access is paused because Meta could not confirm its registration. Contact administration.", updatedAt: new Date(),
            }).where(eq(monetixWhatsAppNumberRequestsTable.id, current.requestId));
            await tx.insert(monetixWhatsAppNumberRequestEventsTable).values({
              requestId: current.requestId, actorUserId: actor(res), actorRole: "system",
              action: "status_changed", fromStatus: "active", toStatus: "suspended",
              internalNote: "Provider synchronization could not confirm the matching connected and verified number. Monetix access paused; no Meta deregistration performed.",
            });
          }
        });
      }
    }
    req.log.info({ actorUserId: actor(res), available: state.available, errorCode: state.errorCode }, "Monetix WhatsApp provider refreshed");
    res.setHeader("Cache-Control", "private, no-store");
    res.json(GetMonetixWhatsAppProviderResponse.parse(state));
  } catch (error) { errorResult(req, res, error); }
});

router.get("/qtone/me/monetix-whatsapp-numbers", async (_req, res): Promise<void> => {
  const rows = await db.select().from(monetixWhatsAppNumbersTable)
    .where(eq(monetixWhatsAppNumbersTable.creatorId, res.locals.monetixWhatsAppCreator.id))
    .orderBy(desc(monetixWhatsAppNumbersTable.createdAt)).limit(50);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(ListMyMonetixWhatsAppNumbersResponse.parse(rows.map(publicNumber)));
});

router.get("/qtone/admin/monetix-whatsapp-numbers", async (req, res): Promise<void> => {
  const rows = await db.select({ number: monetixWhatsAppNumbersTable, creator: qtoneCreatorsTable })
    .from(monetixWhatsAppNumbersTable).innerJoin(qtoneCreatorsTable, eq(monetixWhatsAppNumbersTable.creatorId, qtoneCreatorsTable.id))
    .where(ne(qtoneCreatorsTable.countryCode, "RW")).orderBy(desc(monetixWhatsAppNumbersTable.createdAt)).limit(500);
  req.log.info({ actorUserId: actor(res), action: "whatsapp_number_inventory_viewed", count: rows.length }, "Monetix assigned WhatsApp numbers accessed");
  res.setHeader("Cache-Control", "private, no-store");
  res.json(ListAdminMonetixWhatsAppNumbersResponse.parse(rows.map(row => adminNumber(row.number, row.creator))));
});

router.post("/qtone/admin/monetix-whatsapp-number-requests/:requestId/assign",
  requireMonetixMarket, requireMonetixAdmin, async (req, res): Promise<void> => {
    const params = AssignMonetixWhatsAppNumberParams.safeParse(req.params);
    const body = AssignMonetixWhatsAppNumberBody.safeParse(req.body);
    if (!params.success || !body.success || body.data.adminNote.trim().length < 4) {
      res.status(400).json({ error: "Select a registered Meta number and provide a review note." }); return;
    }
    try {
      // Fresh provider evidence is mandatory; no manual Active switch or cached success.
      const state = await readMonetixWhatsAppProvider(true);
      if (!state.available || !state.inventoryComplete) fail(state.reason ?? "A complete live Meta inventory is required before assignment.", 503);
      const phone = state.phoneNumbers.find(item => item.id === body.data.phoneNumberId);
      const result = await db.transaction(async tx => {
        const [row] = await tx.select({ request: monetixWhatsAppNumberRequestsTable, creator: qtoneCreatorsTable })
          .from(monetixWhatsAppNumberRequestsTable).innerJoin(qtoneCreatorsTable, eq(monetixWhatsAppNumberRequestsTable.creatorId, qtoneCreatorsTable.id))
          .where(eq(monetixWhatsAppNumberRequestsTable.id, params.data.requestId)).for("update");
        if (!row || !isCountryInPlatformMarket("monetix", row.creator.countryCode)) fail("Monetix request not found.", 404);
        if (row.creator.status !== "active") fail("The creator profile is not active.");
        const reason = assignmentBlockReason(row.request.status, revealMonetixWhatsAppPhone(row.request.phoneCiphertext), phone);
        if (reason) fail(reason);
        if (!phone) fail("The selected number is not available.");
        const canonical = canonicalWhatsAppPhone(phone.displayPhoneNumber)!;
        const now = new Date();
        const [saved] = await tx.insert(monetixWhatsAppNumbersTable).values({
          creatorId: row.creator.id, requestId: row.request.id, wabaId: monetixWhatsAppAssets().wabaId,
          phoneNumberId: phone.id, phoneCiphertext: protectMonetixWhatsAppPhone(canonical).ciphertext,
          businessDisplayName: phone.verifiedName!, status: "active", providerStatus: phone.providerStatus,
          qualityRating: phone.qualityRating, lastVerifiedAt: new Date(state.checkedAt), assignedBy: actor(res),
        }).returning();
        await tx.update(monetixWhatsAppNumberRequestsTable).set({
          status: "active", statusMessage: "Your Meta-verified business number has been assigned in Monetix. Messaging and AI tools are not enabled yet.",
          reviewedAt: now, reviewedBy: actor(res), updatedAt: now,
        }).where(eq(monetixWhatsAppNumberRequestsTable.id, row.request.id));
        await tx.insert(monetixWhatsAppNumberRequestEventsTable).values({
          requestId: row.request.id, actorUserId: actor(res), actorRole: "admin", action: "status_changed",
          fromStatus: row.request.status, toStatus: "active",
          internalNote: `Live Meta registration and requested number matched before assignment. ${body.data.adminNote.trim()}`,
        });
        return adminNumber(saved, row.creator);
      });
      res.status(201).json(AssignMonetixWhatsAppNumberResponse.parse(result));
    } catch (error) { errorResult(req, res, error); }
  });

router.patch("/qtone/admin/monetix-whatsapp-numbers/:numberId", async (req, res): Promise<void> => {
  const params = ChangeMonetixWhatsAppNumberStatusParams.safeParse(req.params);
  const body = ChangeMonetixWhatsAppNumberStatusBody.safeParse(req.body);
  if (!params.success || !body.success || body.data.adminNote.trim().length < 4) {
    res.status(400).json({ error: "Choose a valid access status and provide an internal note." }); return;
  }
  try {
    const state = body.data.status === "active" ? await readMonetixWhatsAppProvider(true) : null;
    if (state && (!state.available || !state.inventoryComplete)) fail(state.reason ?? "Live Meta verification is required to resume access.", 503);
    const result = await db.transaction(async tx => {
      const [row] = await tx.select({ number: monetixWhatsAppNumbersTable, creator: qtoneCreatorsTable })
        .from(monetixWhatsAppNumbersTable).innerJoin(qtoneCreatorsTable, eq(monetixWhatsAppNumbersTable.creatorId, qtoneCreatorsTable.id))
        .where(eq(monetixWhatsAppNumbersTable.id, params.data.numberId)).for("update");
      if (!row || !isCountryInPlatformMarket("monetix", row.creator.countryCode)) fail("Monetix assignment not found.", 404);
      if (row.number.wabaId !== monetixWhatsAppAssets().wabaId) {
        fail("This assignment belongs to a different WhatsApp account. No changes were made.");
      }
      const reason = numberStatusBlockReason(row.number.status, body.data.status);
      if (reason) fail(reason);
      const phone = state?.phoneNumbers.find(item => item.id === row.number.phoneNumberId);
      if (state) {
        if (row.creator.status !== "active") fail("The creator profile is not active.");
        const blocked = assignmentBlockReason("approved", revealMonetixWhatsAppPhone(row.number.phoneCiphertext), phone);
        if (blocked) fail(blocked);
      }
      const [saved] = await tx.update(monetixWhatsAppNumbersTable).set({
        status: body.data.status, updatedAt: new Date(),
        ...(phone && state ? { providerStatus: phone.providerStatus, qualityRating: phone.qualityRating, lastVerifiedAt: new Date(state.checkedAt) } : {}),
      }).where(eq(monetixWhatsAppNumbersTable.id, row.number.id)).returning();
      await tx.update(monetixWhatsAppNumberRequestsTable).set({
        status: body.data.status, updatedAt: new Date(), reviewedBy: actor(res), reviewedAt: new Date(),
        statusMessage: body.data.status === "active"
          ? "Your Meta-verified number's Monetix access has resumed. Messaging and AI tools are not enabled yet."
          : body.data.status === "suspended" ? "Your number's Monetix access is paused. Contact administration."
          : "Your number has been disconnected from Monetix. Its Meta registration has not been changed.",
      }).where(eq(monetixWhatsAppNumberRequestsTable.id, row.number.requestId));
      await tx.insert(monetixWhatsAppNumberRequestEventsTable).values({
        requestId: row.number.requestId, actorUserId: actor(res), actorRole: "admin", action: row.number.status === body.data.status ? "review_updated" : "status_changed",
        fromStatus: row.number.status, toStatus: body.data.status, internalNote: body.data.adminNote.trim(),
      });
      return adminNumber(saved, row.creator);
    });
    res.json(ChangeMonetixWhatsAppNumberStatusResponse.parse(result));
  } catch (error) { errorResult(req, res, error); }
});

export default router;
